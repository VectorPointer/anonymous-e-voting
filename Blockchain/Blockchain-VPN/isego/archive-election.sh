#!/usr/bin/env bash
# =============================================================================
# archive-election.sh - Package ISEGO audit artifacts after an election
#
# Role: ISEGO operator | Auditor
# Mode: production-isego | development-local
#
# What this script does:
#   1. Copies manifest, genesis, validators and node logs into an audit package.
#   2. Writes checksums for every packaged file.
#   3. Creates and signs a compressed audit package when the ISEGO signing key exists.
#
# Safety:
#   - Requires --config before reading operational paths.
#   - Does not delete election data.
#   - Kubernetes flags are explicitly rejected for P22.1.
# =============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=../common/lib.sh
source "$SCRIPT_DIR/../common/lib.sh"

CONFIG_FILE=""
ELECTION_ID=""

show_help() {
  cat <<'HELP'
Usage: archive-election.sh --config <file> --election-id <id>

Package ISEGO election artifacts and Docker logs for audit.

Required:
  --config <file>   Explicit P22.1 configuration file.
  --election-id     Election identifier to archive.

Unsupported in P22.1:
  --k8s, --k8s-namespace

Exit codes:
  0 on success; non-zero on validation, archive or signing failure.
HELP
  exit 0
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --config) CONFIG_FILE="$2"; shift 2 ;;
    --election-id) ELECTION_ID="$2"; shift 2 ;;
    --k8s|--k8s-namespace) k8s_not_supported ;;
    --help|-h) show_help ;;
    *) die "Unknown option: $1. Run with --help." ;;
  esac
done

[[ -n "$CONFIG_FILE" ]] || die "--config <file> is required. Run with --help."
load_blockchain_vpn_config "$CONFIG_FILE"
[[ -n "$ELECTION_ID" ]] || die "--election-id is required. Run with --help."

require_command docker
require_command jq
require_command curl
require_command sha256sum

ELEC_DIR="$(election_dir "$ELECTION_ID")"
require_dir "$ELEC_DIR"

ARCHIVE_DIR="$ELEC_DIR/audit-package"
mkdir -p "$ARCHIVE_DIR/logs"

log_info "Collecting audit package for election $ELECTION_ID..."

for f in election-manifest.json election-manifest.sig genesis.json static-nodes.json validators.json; do
  if [[ -f "$ELEC_DIR/$f" ]]; then
    cp "$ELEC_DIR/$f" "$ARCHIVE_DIR/"
  fi
done

ISEGO_ROLES=("rpc" "validator-isego-1" "validator-isego-2")

for role in "${ISEGO_ROLES[@]}"; do
  cname="$(container_name "$ELECTION_ID" "$role")"
  log_file="$ARCHIVE_DIR/logs/${role}.log"
  if docker inspect "$cname" &>/dev/null; then
    docker logs "$cname" > "$log_file" 2>&1 || true
    log_info "Logs collected for $role."
  else
    log_warn "Container $cname not found; logs were not collected."
  fi
done

MANIFEST="$ELEC_DIR/election-manifest.json"
if [[ -f "$MANIFEST" ]]; then
  jq '.validators' "$MANIFEST" > "$ARCHIVE_DIR/validator-identities.json"
fi

RPC_HOST="$(json_field "$MANIFEST" '.nodes.rpc.host' 2>/dev/null || true)"
RPC_PORT="$(json_field "$MANIFEST" '.nodes.rpc.httpPort' 2>/dev/null || true)"

if [[ -n "$RPC_HOST" && -n "$RPC_PORT" ]]; then
  BLOCK_INFO="$(curl -s -X POST "http://${RPC_HOST}:${RPC_PORT}" \
    -H "Content-Type: application/json" \
    -d '{"jsonrpc":"2.0","method":"eth_blockNumber","params":[],"id":1}' 2>/dev/null || printf '{}')"
  printf '%s\n' "$BLOCK_INFO" > "$ARCHIVE_DIR/last-block-number.json"
  log_info "Last block number recorded."
fi

(cd "$ARCHIVE_DIR" && find . -type f ! -name "checksums.sha256" -exec sha256sum {} + > checksums.sha256)
log_info "Checksums written."

SIGN_KEY="${BASE_DATA_DIR}/isego/signing-key.pem"
AUDIT_TAR="$ELEC_DIR/audit-package-${ELECTION_ID}.tar.gz"

tar -czf "$AUDIT_TAR" -C "$ELEC_DIR" "audit-package"

if [[ -f "$SIGN_KEY" ]]; then
  sign_file "$SIGN_KEY" "$AUDIT_TAR" "${AUDIT_TAR}.sig"
  log_info "Audit package signed."
fi

cat <<EOF

========================================================================
  Audit package created for election $ELECTION_ID
========================================================================
  Directory:  $ARCHIVE_DIR
  Tarball:    $AUDIT_TAR
  Signature:  ${AUDIT_TAR}.sig

  Contents:
    - election-manifest.json and signature
    - genesis.json and static-nodes.json
    - validator-identities.json
    - ISEGO node logs
    - last-block-number.json
    - checksums.sha256
========================================================================
EOF

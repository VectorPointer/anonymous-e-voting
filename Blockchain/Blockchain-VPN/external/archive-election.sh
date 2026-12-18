#!/usr/bin/env bash
# =============================================================================
# archive-election.sh — Package local audit data after an election closes
# =============================================================================
# Collects the election manifest, validator logs and your public key into a
# compressed archive that you can send to ISEGO for the consolidated audit
# package.  Your private validator key is never included.
# =============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=../common/lib.sh
source "$SCRIPT_DIR/../common/lib.sh"

# ── Parameters ─────────────────────────────────────────────────────────────────
CONFIG_FILE=""
ELECTION_ID=""
ROLE=""

usage() {
  cat <<'USAGE'
Usage: archive-election.sh --config <file> --election-id <id> [--role <name>]

Packages local validator data (manifest, logs, public key) into an audit
archive.  Your private key is never included.

Required:
  --config <file>  Explicit P22.1 configuration file.
  --election-id    Election identifier, as provided by ISEGO.

Optional:
  --role           Your node identifier. If omitted, EXTERNAL_ROLE is read from config.
  --help           Show this help.
USAGE
  exit 0
}

# ── Argument parsing ───────────────────────────────────────────────────────────
while [[ $# -gt 0 ]]; do
  case "$1" in
    --config)      CONFIG_FILE="$2";  shift 2 ;;
    --election-id) ELECTION_ID="$2"; shift 2 ;;
    --role)        ROLE="$2";        shift 2 ;;
    --help|-h)     usage ;;
    *) die "Unknown option: $1  Run with --help to see usage." ;;
  esac
done

# ── Validation ─────────────────────────────────────────────────────────────────
[[ -n "$CONFIG_FILE" ]] || die "--config <file> is required.  Run with --help to see usage."
load_blockchain_vpn_config "$CONFIG_FILE"
if [[ -z "$ROLE" && -n "${EXTERNAL_ROLE:-}" ]]; then ROLE="$EXTERNAL_ROLE"; fi
[[ -n "$ELECTION_ID" ]] || die "--election-id is required.  Run with --help to see usage."
[[ -n "$ROLE"        ]] || die "--role is required.  Run with --help to see usage."
require_valid_role "--role" "$ROLE"

# ── Preflight checks ───────────────────────────────────────────────────────────
require_base_tools

# ── Paths ──────────────────────────────────────────────────────────────────────
NODE_DIR="$(node_data_dir "$ELECTION_ID" "validator-${ROLE}")"
require_dir "$NODE_DIR"

ARCHIVE_DIR="${NODE_DIR}/audit-package"
mkdir -p "$ARCHIVE_DIR"
log_info "Collecting audit data for $ROLE — election $ELECTION_ID ..."

# ── Collect artefacts ──────────────────────────────────────────────────────────
for f in election-manifest.json genesis.json static-nodes.json; do
  [[ -f "$NODE_DIR/$f" ]] && cp "$NODE_DIR/$f" "$ARCHIVE_DIR/" && log_info "  Copied $f"
done

# Public key and address (never the private key)
LOCAL_KEY_PUB="${BASE_DATA_DIR}/${ROLE}/validator/key.pub"
LOCAL_ADDR="${BASE_DATA_DIR}/${ROLE}/validator/address"
[[ -f "$LOCAL_KEY_PUB" ]] && cp "$LOCAL_KEY_PUB" "$ARCHIVE_DIR/validator-key.pub" && log_info "  Copied validator-key.pub"
[[ -f "$LOCAL_ADDR"    ]] && cp "$LOCAL_ADDR"    "$ARCHIVE_DIR/validator-address"  && log_info "  Copied validator-address"

# ── Collect container logs ─────────────────────────────────────────────────────
CNAME="$(container_name "$ELECTION_ID" "validator-${ROLE}")"
if docker inspect "$CNAME" &>/dev/null; then
  docker logs "$CNAME" > "$ARCHIVE_DIR/validator.log" 2>&1 || true
  log_info "  Container logs collected."
else
  log_warn "Container $CNAME not found — logs not collected."
fi

# ── Checksums ──────────────────────────────────────────────────────────────────
(cd "$ARCHIVE_DIR" && find . -type f ! -name "checksums.sha256" -exec sha256sum {} + > checksums.sha256)
log_info "  Checksums written."

# ── Package ────────────────────────────────────────────────────────────────────
ARCHIVE_TAR="${NODE_DIR}/audit-package-${ELECTION_ID}-${ROLE}.tar.gz"
tar -czf "$ARCHIVE_TAR" -C "$NODE_DIR" "audit-package"

# ── Summary ────────────────────────────────────────────────────────────────────
print_box "Audit archive created — election $ELECTION_ID" \
  "Role    : $ROLE" \
  "Archive : $ARCHIVE_TAR" \
  "" \
  "This archive does NOT contain your private validator key." \
  "Send it to ISEGO via secure channel if requested."

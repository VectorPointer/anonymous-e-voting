#!/usr/bin/env bash
# =============================================================================
# start-election.sh — Start the local validator node for an election
# =============================================================================
# This script verifies the election bundle sent by ISEGO and starts your
# local Besu validator node.  Run it once per election, after receiving the
# bundle from ISEGO.
#
# What this script does:
#   1. Verifies the bundle signature (ensures it came from ISEGO unmodified)
#   2. Extracts the bundle
#   3. Verifies file checksums
#   4. Copies your local validator key into the election directory
#   5. Starts the Besu container
# =============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=../common/lib.sh
source "$SCRIPT_DIR/../common/lib.sh"

# ── Parameters ─────────────────────────────────────────────────────────────────
CONFIG_FILE=""
BUNDLE_PATH=""
SIGNING_PUB=""

usage() {
  cat <<'USAGE'
Usage: start-election.sh --config <file> --bundle <bundle.tar.gz> --signing-pub <signing-pub.pem>

Verifies, extracts and starts the Besu validator for an election.

Required:
  --config <file>  Explicit P22.1 configuration file.
  --bundle         Path to the election bundle file received from ISEGO.
  --signing-pub    Path to the ISEGO public signing key (signing-pub.pem).
  --help           Show this help.

Config keys used:
  BESU_*, WIREGUARD_*, PTI_MODE.

Both files are provided by ISEGO.  You must have already run bootstrap-node.sh
on this machine before running this script.

Example:
  ./external/start-election.sh \
    --config ./external/company.env \
    --bundle  bundle-empresa-election-001.tar.gz \
    --signing-pub signing-pub.pem
USAGE
  exit 0
}

# ── Argument parsing ───────────────────────────────────────────────────────────
while [[ $# -gt 0 ]]; do
  case "$1" in
    --config)     CONFIG_FILE="$2"; shift 2 ;;
    --bundle)      BUNDLE_PATH="$2"; shift 2 ;;
    --signing-pub) SIGNING_PUB="$2"; shift 2 ;;
    --help|-h)     usage ;;
    *) die "Unknown option: $1  Run with --help to see usage." ;;
  esac
done

# ── Validation ─────────────────────────────────────────────────────────────────
[[ -n "$CONFIG_FILE" ]] || die "--config is required.  Run with --help to see usage."
load_blockchain_vpn_config "$CONFIG_FILE"
[[ -n "$BUNDLE_PATH"  ]] || die "--bundle is required.  Run with --help to see usage."
[[ -n "$SIGNING_PUB"  ]] || die "--signing-pub is required.  Run with --help to see usage."

require_file "$BUNDLE_PATH"
require_file "$SIGNING_PUB"
require_file "${BUNDLE_PATH}.sig"

# ── Preflight checks ───────────────────────────────────────────────────────────
require_base_tools
ensure_besu_image

# ── Verify bundle signature ────────────────────────────────────────────────────
log_info "Verifying bundle signature ..."
verify_signature "$SIGNING_PUB" "$BUNDLE_PATH" "${BUNDLE_PATH}.sig" \
  || die "INVALID SIGNATURE: the bundle may have been modified or the signing key
       does not match.  Contact ISEGO before proceeding."
log_info "Bundle signature is valid."

# ── Extract bundle ─────────────────────────────────────────────────────────────
EXTRACT_DIR="$(mktemp -d)"
tar -xzf "$BUNDLE_PATH" -C "$EXTRACT_DIR"

BUNDLE_DIR="$(find "$EXTRACT_DIR" -maxdepth 1 -type d -name "bundle-*" | head -1)"
[[ -d "$BUNDLE_DIR" ]] \
  || die "No bundle-* directory found inside the archive.  The bundle may be corrupted."

# ── Verify file checksums ──────────────────────────────────────────────────────
log_info "Verifying file integrity ..."
(cd "$BUNDLE_DIR" && sha256sum -c checksums.sha256) \
  || die "CHECKSUM MISMATCH: one or more files inside the bundle have been altered.
       Contact ISEGO before proceeding."
log_info "File integrity verified."

# ── Verify manifest signature ──────────────────────────────────────────────────
log_info "Verifying manifest signature ..."
verify_signature "$SIGNING_PUB" "$BUNDLE_DIR/election-manifest.json" "$BUNDLE_DIR/election-manifest.sig" \
  || die "INVALID MANIFEST SIGNATURE.  Contact ISEGO before proceeding."
log_info "Manifest signature is valid."

# ── Read manifest ──────────────────────────────────────────────────────────────
MANIFEST="$BUNDLE_DIR/election-manifest.json"
ELECTION_ID="$(json_field "$MANIFEST" "electionId")"
CHAIN_ID="$(json_field "$MANIFEST" "chainId")"
log_info "Election : $ELECTION_ID  (chainId: $CHAIN_ID)"

# ── Detect role from bundle directory name ─────────────────────────────────────
ROLE="${BUNDLE_DIR#"${EXTRACT_DIR}/bundle-"}"
require_valid_role "bundle role" "$ROLE"
log_info "Role     : $ROLE"

# ── Prepare election directory ─────────────────────────────────────────────────
NODE_DIR="$(node_data_dir "$ELECTION_ID" "validator-${ROLE}")"
mkdir -p "$NODE_DIR"

cp "$BUNDLE_DIR/genesis.json"           "$NODE_DIR/"
cp "$BUNDLE_DIR/static-nodes.json"      "$NODE_DIR/"
cp "$BUNDLE_DIR/config.toml"            "$NODE_DIR/"
cp "$BUNDLE_DIR/election-manifest.json" "$NODE_DIR/"

# ── Security checks on config.toml ────────────────────────────────────────────
CONFIG_TOML="$NODE_DIR/config.toml"
if localhost_mode_enabled; then
  log_warn "LOCALHOST_MODE active: config.toml security checks skipped in local mode"
else
  grep -qi 'rpc-http-enabled *= *true' "$CONFIG_TOML" \
    && die "SECURITY: $CONFIG_TOML has rpc-http-enabled=true.
       External validators must not expose the HTTP RPC. Contact ISEGO."
  grep -qi 'rpc-http-host *= *"0\.0\.0\.0"' "$CONFIG_TOML" \
    && die "SECURITY: $CONFIG_TOML has rpc-http-host=\"0.0.0.0\".
       Besu must never listen on 0.0.0.0 — only on the WireGuard IP. Contact ISEGO."
fi

# ── Copy local validator key ───────────────────────────────────────────────────
LOCAL_KEY="${BASE_DATA_DIR}/${ROLE}/validator/key"
require_file "$LOCAL_KEY"
cp "$LOCAL_KEY" "$NODE_DIR/key"
chmod 600 "$NODE_DIR/key"
log_info "Validator private key copied from $LOCAL_KEY"

# ── Clean up temp extraction ───────────────────────────────────────────────────
rm -rf "$EXTRACT_DIR"

# ── Start container ────────────────────────────────────────────────────────────
CNAME="$(container_name "$ELECTION_ID" "validator-${ROLE}")"

if is_container_running "$CNAME"; then
  log_info "Container $CNAME is already running."
else
  stop_container_safe "$CNAME"
  log_info "Starting $CNAME ..."

  besu_docker_run -d \
    --name "$CNAME" \
    --network host \
    --restart unless-stopped \
    -v "$NODE_DIR:/opt/besu/data" \
    "$BESU_IMAGE" \
    --config-file=/opt/besu/data/config.toml

  log_info "Container started."
fi

# ── Health check ──────────────────────────────────────────────────────────────
sleep 5
is_container_running "$CNAME" \
  || log_warn "Container $CNAME is not running.  Check logs: docker logs $CNAME"

# ── Summary ────────────────────────────────────────────────────────────────────
print_box "Validator $ROLE started — election $ELECTION_ID" \
  "Container : $CNAME" \
  "Data dir  : $NODE_DIR" \
  "" \
  "Useful commands:" \
  "  Check status : docker logs $CNAME --tail 20" \
  "  Stop         : ./external/stop-election.sh --election-id $ELECTION_ID --role $ROLE" \
  "  Archive      : ./external/archive-election.sh --election-id $ELECTION_ID --role $ROLE"

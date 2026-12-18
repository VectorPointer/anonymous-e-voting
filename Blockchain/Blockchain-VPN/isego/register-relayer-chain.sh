#!/usr/bin/env bash
# =============================================================================
# register-relayer-chain.sh - Register an election chain in the Relayer registry
#
# Role: ISEGO operator
# Mode: production-isego | development-local
#
# What this script does:
#   1. Upserts a chain entry into the Relayer registry JSON.
#   2. Optionally sends SIGHUP to a live Relayer process using an explicit PID file.
#
# Safety:
#   - Requires --config before writing the registry.
#   - Stores only a key reference, never a private key.
#   - Kubernetes synchronization is explicitly rejected for P22.1.
# =============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WORKSPACE_ROOT="$(cd "$SCRIPT_DIR/../../.." && pwd)"

# shellcheck source=../common/lib.sh
source "$SCRIPT_DIR/../common/lib.sh"

CONFIG_FILE=""
CHAIN_REF=""
TIER=""
CHAIN_ID=""
RPC_URL=""
RELAYER_KEY_REF=""
REGISTRY_PATH=""
RELAYER_PID_FILE_OVERRIDE=""

usage() {
  cat <<'USAGE'
Usage: register-relayer-chain.sh --config <file> --chain-ref <ref> --tier <free|premium> \
                                 --chain-id <n> --rpc-url <url> \
                                 --relayer-key-ref <scheme:value> [--registry-path <path>]

Register or update a chain in the Relayer registry. The relayer private key is
not passed here; only a reference such as env:RELAYER_KEY_ELECTION_001 is stored.

Required:
  --config <file>             Explicit P22.1 configuration file.
  --chain-ref <ref>           Stable operational chain identity.
  --tier <free|premium>       Chain tier.
  --chain-id <n>              EVM chainId.
  --rpc-url <url>             Chain RPC URL.
  --relayer-key-ref <scheme>  Secret reference, for example env:RELAYER_KEY_X.

Optional:
  --registry-path <path>              Override RELAYER_REGISTRY_PATH from config.
  --signal-relayer-pid-file <path>    Override RELAYER_PID_FILE from config.

Unsupported in P22.1:
  --k8s-namespace

Exit codes:
  0 on success; non-zero on validation or registry update failure.
USAGE
  exit "${1:-0}"
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --config) CONFIG_FILE="$2"; shift 2 ;;
    --chain-ref) CHAIN_REF="$2"; shift 2 ;;
    --tier) TIER="$2"; shift 2 ;;
    --chain-id) CHAIN_ID="$2"; shift 2 ;;
    --rpc-url) RPC_URL="$2"; shift 2 ;;
    --relayer-key-ref) RELAYER_KEY_REF="$2"; shift 2 ;;
    --registry-path) REGISTRY_PATH="$2"; shift 2 ;;
    --signal-relayer-pid-file) RELAYER_PID_FILE_OVERRIDE="$2"; shift 2 ;;
    --k8s-namespace) k8s_not_supported ;;
    --help|-h) usage 0 ;;
    *) usage 1 ;;
  esac
done

# Save CLI-provided values before sourcing the config file.
# load_config_file uses `set -a; source`, which would silently override variables
# whose names match config keys (e.g. CHAIN_REF, CHAIN_ID, RPC_URL). CLI args
# must always win.
_CLI_CHAIN_REF="$CHAIN_REF"
_CLI_TIER="$TIER"
_CLI_CHAIN_ID="$CHAIN_ID"
_CLI_RPC_URL="$RPC_URL"
_CLI_RELAYER_KEY_REF="$RELAYER_KEY_REF"

[[ -n "$CONFIG_FILE" ]] || die "--config <file> is required. Run with --help."
load_config_file "$CONFIG_FILE"
require_config_var RELAYER_REGISTRY_PATH

# Restore CLI values (take precedence over config).
if [[ -n "$_CLI_CHAIN_REF" ]]; then CHAIN_REF="$_CLI_CHAIN_REF"; fi
if [[ -n "$_CLI_TIER" ]]; then TIER="$_CLI_TIER"; fi
if [[ -n "$_CLI_CHAIN_ID" ]]; then CHAIN_ID="$_CLI_CHAIN_ID"; fi
if [[ -n "$_CLI_RPC_URL" ]]; then RPC_URL="$_CLI_RPC_URL"; fi
if [[ -n "$_CLI_RELAYER_KEY_REF" ]]; then RELAYER_KEY_REF="$_CLI_RELAYER_KEY_REF"; fi

if [[ -z "$REGISTRY_PATH" ]]; then REGISTRY_PATH="$RELAYER_REGISTRY_PATH"; fi
if [[ -z "$RELAYER_PID_FILE_OVERRIDE" && -n "${RELAYER_PID_FILE:-}" ]]; then
  RELAYER_PID_FILE_OVERRIDE="$RELAYER_PID_FILE"
fi

[[ -n "$CHAIN_REF" ]] || die "--chain-ref is required."
[[ -n "$TIER" ]] || die "--tier is required."
[[ "$TIER" == "free" || "$TIER" == "premium" ]] || die "--tier must be 'free' or 'premium'."
[[ -n "$CHAIN_ID" ]] || die "--chain-id is required."
require_positive_int "--chain-id" "$CHAIN_ID"
[[ -n "$RPC_URL" ]] || die "--rpc-url is required."
require_url "--rpc-url" "$RPC_URL"
require_https_url_for_production "--rpc-url" "$RPC_URL"
[[ -n "$RELAYER_KEY_REF" ]] || die "--relayer-key-ref is required."
require_not_placeholder "--relayer-key-ref" "$RELAYER_KEY_REF"

require_command node

UPSERT_ARGS=(
  upsert-chain
  --registry-path "$REGISTRY_PATH"
  --chain-ref "$CHAIN_REF"
  --tier "$TIER"
  --chain-id "$CHAIN_ID"
  --rpc-url "$RPC_URL"
  --relayer-key-ref "$RELAYER_KEY_REF"
)

mkdir -p "$(dirname "$REGISTRY_PATH")"

log_info "Upserting chain in $REGISTRY_PATH (chainRef=$CHAIN_REF, tier=$TIER)."
node "$WORKSPACE_ROOT/Blockchain/Relayer/scripts/relayer-registry.mjs" "${UPSERT_ARGS[@]}" >/dev/null

if [[ -n "$RELAYER_PID_FILE_OVERRIDE" && -f "$RELAYER_PID_FILE_OVERRIDE" ]]; then
  RELAYER_PID="$(tr -d '[:space:]' < "$RELAYER_PID_FILE_OVERRIDE" 2>/dev/null || true)"
  if [[ -n "$RELAYER_PID" ]] && kill -0 "$RELAYER_PID" >/dev/null 2>&1; then
    log_info "Sending SIGHUP to Relayer PID $RELAYER_PID to reload the registry."
    kill -HUP "$RELAYER_PID"
  else
    log_info "PID file exists but the Relayer process is not running. Start the Relayer before serving this election."
  fi
fi

log_info "Registry update complete: chainRef=$CHAIN_REF"

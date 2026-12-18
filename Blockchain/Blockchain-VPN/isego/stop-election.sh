#!/usr/bin/env bash
# =============================================================================
# stop-election.sh - Stop ISEGO Besu nodes for an election
#
# Role: ISEGO operator
# Mode: production-isego | development-local
#
# What this script does:
#   1. Validates explicit config and election id.
#   2. Stops the three ISEGO Docker containers.
#   3. Preserves all data and logs in the election directory.
#
# Safety:
#   - Does not delete data.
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
Usage: stop-election.sh --config <file> --election-id <id>

Stop the three ISEGO Besu containers for an election. Data is preserved.

Required:
  --config <file>   Explicit P22.1 configuration file.
  --election-id     Election identifier to stop.

Unsupported in P22.1:
  --k8s, --k8s-namespace

Exit codes:
  0 on success; non-zero on validation or Docker failure.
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

require_base_tools

ISEGO_ROLES=("validator-isego-2" "validator-isego-1" "rpc")

log_info "Stopping election $ELECTION_ID on ISEGO (docker)..."
for role in "${ISEGO_ROLES[@]}"; do
  stop_container_safe "$(container_name "$ELECTION_ID" "$role")"
done

log_info "Election $ELECTION_ID stopped. Data remains in $(election_dir "$ELECTION_ID")."

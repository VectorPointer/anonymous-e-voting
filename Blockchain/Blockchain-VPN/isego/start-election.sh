#!/usr/bin/env bash
# =============================================================================
# start-election.sh - Start ISEGO Besu nodes for an election
#
# Role: ISEGO operator
# Mode: production-isego | development-local
#
# What this script does:
#   1. Validates the prepared election artifacts.
#   2. Starts the three ISEGO Besu containers in Docker host-network mode.
#   3. Prints RPC checks for the operator.
#
# Safety:
#   - Requires --config before any Docker side effects.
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
Usage: start-election.sh --config <file> --election-id <id>

Start the three ISEGO Besu nodes for a prepared election.

Required:
  --config <file>   Explicit P22.1 configuration file.
  --election-id     Election identifier to start.

Unsupported in P22.1:
  --k8s, --k8s-namespace, --k8s-node-name, --k8s-storage-size

Config keys used:
  BESU_*, BESU_RPC_HTTP_PORT, RPC_P2P_PORT,
  VALIDATOR_ISEGO1_P2P_PORT, VALIDATOR_ISEGO2_P2P_PORT.

Exit codes:
  0 on success; non-zero on validation or Docker/Besu failure.
HELP
  exit 0
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --config) CONFIG_FILE="$2"; shift 2 ;;
    --election-id) ELECTION_ID="$2"; shift 2 ;;
    --k8s|--k8s-namespace|--k8s-node-name|--k8s-storage-size) k8s_not_supported ;;
    --help|-h) show_help ;;
    *) die "Unknown option: $1. Run with --help." ;;
  esac
done

[[ -n "$CONFIG_FILE" ]] || die "--config <file> is required. Run with --help."
load_besu_network_config "$CONFIG_FILE"
[[ -n "$ELECTION_ID" ]] || die "--election-id is required. Run with --help."

ELEC_DIR="$(election_dir "$ELECTION_ID")"
require_dir "$ELEC_DIR"
require_file "$ELEC_DIR/election-manifest.json"

ISEGO_ROLES=("rpc" "validator-isego-1" "validator-isego-2")

for role in "${ISEGO_ROLES[@]}"; do
  node_dir="$ELEC_DIR/$role"
  require_file "$node_dir/config.toml"
  require_file "$node_dir/genesis.json"
  require_file "$node_dir/static-nodes.json"
  require_file "$node_dir/key"
done

require_base_tools
ensure_besu_image

log_info "Starting election $ELECTION_ID on ISEGO with Docker host-network mode..."

for role in "${ISEGO_ROLES[@]}"; do
  cname="$(container_name "$ELECTION_ID" "$role")"
  node_dir="$ELEC_DIR/$role"

  if is_container_running "$cname"; then
    log_info "$cname is already running; skipping."
    continue
  fi

  stop_container_safe "$cname" 2>/dev/null || true

  log_info "Starting $cname ..."
  besu_docker_run -d \
    --name "$cname" \
    --network host \
    --restart unless-stopped \
    -v "$node_dir:/opt/besu/data" \
    "$BESU_IMAGE" \
    --config-file=/opt/besu/data/config.toml
done

log_info "Waiting 10 seconds for Besu nodes to settle..."
sleep 10

rpc_host="$(json_field "$ELEC_DIR/election-manifest.json" '.nodes.rpc.host')"
rpc_port="$(json_field "$ELEC_DIR/election-manifest.json" '.nodes.rpc.httpPort')"

cat <<EOF

========================================================================
  Election $ELECTION_ID started on ISEGO (docker)
========================================================================
  RPC endpoint: http://${rpc_host}:${rpc_port}
  Artifacts:    $ELEC_DIR

  Check peers:
    curl -s -X POST http://${rpc_host}:${rpc_port} \
      -H "Content-Type: application/json" \
      -d '{"jsonrpc":"2.0","method":"net_peerCount","params":[],"id":1}'

  Check QBFT validators:
    curl -s -X POST http://${rpc_host}:${rpc_port} \
      -H "Content-Type: application/json" \
      -d '{"jsonrpc":"2.0","method":"qbft_getValidatorsByBlockNumber","params":["latest"],"id":1}'
========================================================================
EOF

#!/usr/bin/env bash
# ============================================================================
# besu-network.sh — Starts a 6-node QBFT Besu network on a single machine.
#
# Works for both loopback IPs and real-IP deployments
# (machine with multiple interfaces or LAN-accessible IPs).
#
# Usage:
#   ./besu-network.sh [--clean] [--isego-ip <ip>] [--empresa-ip <ip>] ...
#
# Requirements: docker, jq, openssl, sha256sum
# ============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# ========================== Defaults ==========================================
ISEGO_WG_IP="${ISEGO_WG_IP:-127.10.0.1}"
EMPRESA_WG_IP="${EMPRESA_WG_IP:-127.10.0.2}"
AUDITORA_WG_IP="${AUDITORA_WG_IP:-127.10.0.3}"
ELECTION_ID="${BESU_ELECTION_ID:-local-besu-001}"
CHAIN_ID="${BESU_CHAIN_ID:-1337}"
export BASE_DATA_DIR="${BASE_DATA_DIR:-${XDG_STATE_HOME:-$HOME/.local/state}/pti-project/besu-local}"
export BESU_LOG_LEVEL="${BESU_LOG_LEVEL:-DEBUG}"

DEV_CONFIG="${BESU_DEV_CONFIG:-$SCRIPT_DIR/config/dev.env}"

CLEAN=false
CLEAN_ONLY=false
CLI_ISEGO_WG_IP_SET=false
CLI_EMPRESA_WG_IP_SET=false
CLI_AUDITORA_WG_IP_SET=false
CLI_ELECTION_ID_SET=false
CLI_CHAIN_ID_SET=false

# ========================== Arguments =========================================
while [[ $# -gt 0 ]]; do
  case "$1" in
    --clean)        CLEAN=true; shift ;;
    --clean-only)   CLEAN=true; CLEAN_ONLY=true; shift ;;
    --isego-ip)     ISEGO_WG_IP="$2"; CLI_ISEGO_WG_IP_SET=true; shift 2 ;;
    --empresa-ip)   EMPRESA_WG_IP="$2"; CLI_EMPRESA_WG_IP_SET=true; shift 2 ;;
    --auditora-ip)  AUDITORA_WG_IP="$2"; CLI_AUDITORA_WG_IP_SET=true; shift 2 ;;
    --election-id)  ELECTION_ID="$2"; CLI_ELECTION_ID_SET=true; shift 2 ;;
    --chain-id)     CHAIN_ID="$2"; CLI_CHAIN_ID_SET=true; shift 2 ;;
    --config)       DEV_CONFIG="$2"; shift 2 ;;
    --help|-h)
      cat <<'USAGE'
Usage: ./besu-network.sh [options]

Options:
  --clean                   Delete previous data before starting
  --clean-only              Delete previous data and exit without starting nodes
  --isego-ip  <ip>          ISEGO node IP  (default: 127.10.0.1)
  --empresa-ip <ip>         empresa node IP (default: 127.10.0.2)
  --auditora-ip <ip>        auditora node IP (default: 127.10.0.3)
  --election-id <id>        Besu election ID (default: local-besu-001)
  --chain-id <n>            EVM Chain ID (default: 1337)
  --config <path>           Network config file (default: config/dev.env)
  --help                    Show this help
USAGE
      exit 0 ;;
    *) echo "Unknown option: $1"; exit 1 ;;
  esac
done

# Preserve CLI values: the config file is sourced with `set -a; source`, so keys
# present in the config would otherwise silently override explicit CLI args.
_CLI_ISEGO_WG_IP="$ISEGO_WG_IP"
_CLI_EMPRESA_WG_IP="$EMPRESA_WG_IP"
_CLI_AUDITORA_WG_IP="$AUDITORA_WG_IP"
_CLI_ELECTION_ID="$ELECTION_ID"
_CLI_CHAIN_ID="$CHAIN_ID"

# Auto-detect loopback mode based on whether IPs are in the 127.x range.
is_loopback() { [[ "$1" =~ ^127\. ]]; }
if is_loopback "$ISEGO_WG_IP" && is_loopback "$EMPRESA_WG_IP" && is_loopback "$AUDITORA_WG_IP"; then
  export LOCALHOST_MODE=true
  # Unique ports for empresa/auditora nodes (in production they run on separate hosts)
  export VALIDATOR_EMPRESA_P2P_PORT="${VALIDATOR_EMPRESA_P2P_PORT:-30305}"
  export VALIDATOR_AUDITORA_P2P_PORT="${VALIDATOR_AUDITORA_P2P_PORT:-30306}"
else
  export LOCALHOST_MODE=false
fi

export ISEGO_WG_IP EMPRESA_WG_IP AUDITORA_WG_IP

source "$SCRIPT_DIR/common/lib.sh"
load_besu_network_config "$DEV_CONFIG"

# Restore CLI values (CLI must always win over config defaults).
if $CLI_ISEGO_WG_IP_SET; then ISEGO_WG_IP="$_CLI_ISEGO_WG_IP"; fi
if $CLI_EMPRESA_WG_IP_SET; then EMPRESA_WG_IP="$_CLI_EMPRESA_WG_IP"; fi
if $CLI_AUDITORA_WG_IP_SET; then AUDITORA_WG_IP="$_CLI_AUDITORA_WG_IP"; fi
if $CLI_ELECTION_ID_SET; then ELECTION_ID="$_CLI_ELECTION_ID"; fi
if $CLI_CHAIN_ID_SET; then CHAIN_ID="$_CLI_CHAIN_ID"; fi
# Restore BASE_DATA_DIR in case the config overrode it.
export BASE_DATA_DIR="${BASE_DATA_DIR:-${XDG_STATE_HOME:-$HOME/.local/state}/pti-project/besu-local}"
export LOCALHOST_BLOCK_WAIT_SECONDS="${LOCALHOST_BLOCK_WAIT_SECONDS:-180}"
export LOCALHOST_BLOCK_POLL_SECONDS="${LOCALHOST_BLOCK_POLL_SECONDS:-5}"

wait_for_rpc() {
  local rpc_url="$1"
  local max_attempts="${2:-12}"
  for i in $(seq 1 "$max_attempts"); do
    if curl -sf -X POST "$rpc_url" \
      -H "Content-Type: application/json" \
      -d '{"jsonrpc":"2.0","method":"web3_clientVersion","params":[],"id":1}' >/dev/null 2>&1; then
      return 0
    fi
    log_info "  RPC not available yet ($i/$max_attempts) — waiting 5s..."
    sleep 5
  done
  return 1
}

container_data_mount_source() {
  local name="$1"
  docker inspect -f '{{range .Mounts}}{{if eq .Destination "/opt/besu/data"}}{{.Source}}{{end}}{{end}}' "$name" 2>/dev/null || true
}

container_matches_expected_node_dir() {
  local name="$1"
  local expected_dir="$2"
  local mounted_dir
  mounted_dir="$(container_data_mount_source "$name")"
  [[ -n "$mounted_dir" && "$mounted_dir" == "$expected_dir" ]]
}

# ========================== Limpieza ==========================================
if $CLEAN; then
  log_info "Cleaning up previous environment..."
  for cid in $(docker ps -aq --filter "name=besu-${ELECTION_ID}" 2>/dev/null); do
    docker stop "$cid" 2>/dev/null || true
    docker rm "$cid" 2>/dev/null || true
  done

  if docker ps -a --format '{{.Names}}' | grep -q '^isego-relayer-postgres$'; then
    log_info "Cleaning up persisted votes in the local relayer..."
    docker exec isego-relayer-postgres psql -U isego_relayer -d isego_relayer \
      -c "TRUNCATE TABLE relayer_vote_submissions" >/dev/null 2>&1 || true
  fi

  rm -rf "$BASE_DATA_DIR"
  log_info "Environment cleaned."
  if $CLEAN_ONLY; then
    log_info "Cleanup-only mode requested — exiting without starting Besu."
    exit 0
  fi
fi

# ========================== Phase 0: Bootstrap =================================
log_info "===== PHASE 0: Bootstrap of the 3 nodes ====="

if [[ ! -f "$BASE_DATA_DIR/isego/node-registration.json" ]]; then
  "$SCRIPT_DIR/isego/init-isego.sh" \
    --config "$DEV_CONFIG" \
    --wg-ip "$ISEGO_WG_IP" \
    --wg-endpoint "${ISEGO_WG_IP}:51820"
else
  log_info "ISEGO already initialized — skipping bootstrap."
fi

if [[ ! -f "$BASE_DATA_DIR/empresa/node-registration.json" ]]; then
  "$SCRIPT_DIR/external/bootstrap-node.sh" \
    --config "$DEV_CONFIG" \
    --role empresa \
    --wg-ip "$EMPRESA_WG_IP" \
    --wg-endpoint "${EMPRESA_WG_IP}:51821"
else
  log_info "Empresa already initialized — skipping bootstrap."
fi

if [[ ! -f "$BASE_DATA_DIR/auditora/node-registration.json" ]]; then
  "$SCRIPT_DIR/external/bootstrap-node.sh" \
    --config "$DEV_CONFIG" \
    --role auditora \
    --wg-ip "$AUDITORA_WG_IP" \
    --wg-endpoint "${AUDITORA_WG_IP}:51822"
else
  log_info "Auditora already initialized — skipping bootstrap."
fi

# ========================== Phase 1: Prepare election =========================
log_info ""
log_info "===== PHASE 1: Prepare election $ELECTION_ID ====="

ELEC_DIR="$(election_dir "$ELECTION_ID")"
if [[ ! -d "$ELEC_DIR" ]]; then
  "$SCRIPT_DIR/isego/prepare-election.sh" \
    --config "$DEV_CONFIG" \
    --election-id "$ELECTION_ID" \
    --chain-id "$CHAIN_ID" \
    --empresa-reg "$BASE_DATA_DIR/empresa/node-registration.json" \
    --auditora-reg "$BASE_DATA_DIR/auditora/node-registration.json"
else
  log_info "Election already prepared in $ELEC_DIR — skipping."
fi

# ========================== Phase 2: Deploy external keys ====================
log_info ""
log_info "===== PHASE 2: Deploy external keys ====="

for role in empresa auditora; do
  NODE_DIR="$ELEC_DIR/validator-${role}"
  LOCAL_KEY="$BASE_DATA_DIR/${role}/validator/key"
  if [[ ! -f "$NODE_DIR/key" ]]; then
    require_file "$LOCAL_KEY"
    cp "$LOCAL_KEY" "$NODE_DIR/key"
    chmod 600 "$NODE_DIR/key"
    log_info "Key for $role copied to $NODE_DIR/key"
  else
    log_info "Key for $role already present."
  fi
done

# ========================== Phase 3: Start ALL nodes ==================
log_info ""
log_info "===== PHASE 3: Start the 5 Besu nodes ====="

ensure_besu_image

ALL_ROLES=("rpc" "validator-isego-1" "validator-isego-2" "validator-empresa" "validator-auditora")

for role in "${ALL_ROLES[@]}"; do
  CNAME=$(container_name "$ELECTION_ID" "$role")
  NODE_DIR="$ELEC_DIR/$role"

  require_file "$NODE_DIR/config.toml"
  require_file "$NODE_DIR/genesis.json"
  require_file "$NODE_DIR/static-nodes.json"
  require_file "$NODE_DIR/key"

  if is_container_running "$CNAME"; then
    if container_matches_expected_node_dir "$CNAME" "$NODE_DIR"; then
      log_info "$CNAME already running — skipping."
      continue
    fi
    log_warn "$CNAME is running with a stale bind mount. Will recreate with $NODE_DIR"
  fi

  stop_container_safe "$CNAME" 2>/dev/null || true

  log_info "Starting $CNAME ..."
  besu_docker_run -d \
    --name "$CNAME" \
    --network host \
    --restart unless-stopped \
    -v "$NODE_DIR:/opt/besu/data" \
    "$BESU_IMAGE" \
    --config-file=/opt/besu/data/config.toml

  log_info "$CNAME started."
done

# ========================== Phase 4: Verification ==============================
log_info ""
log_info "===== PHASE 4: Verification ====="
log_info "Waiting 15s for node stabilization..."
sleep 15

log_info "Container status:"
ALL_RUNNING=true
for role in "${ALL_ROLES[@]}"; do
  CNAME=$(container_name "$ELECTION_ID" "$role")
  if is_container_running "$CNAME"; then
    log_info "  OK  $CNAME"
  else
    log_warn "  FAIL $CNAME"
    log_warn "  Logs: $(docker logs "$CNAME" --tail 5 2>&1 || echo 'no logs')"
    ALL_RUNNING=false
  fi
done

if ! $ALL_RUNNING; then
  log_error "Not all containers are running. Check the logs above."
  log_info "To view full logs: docker logs besu-${ELECTION_ID}-<role>"
  exit 1
fi

RPC_URL="http://${ISEGO_WG_IP}:${RPC_HTTP_PORT}"

log_info ""
log_info "Waiting for RPC availability at $RPC_URL ..."
if ! wait_for_rpc "$RPC_URL"; then
  log_error "Besu RPC did not become available in time at $RPC_URL"
  exit 1
fi

log_info ""
log_info "Checking peers from RPC ($RPC_URL)..."
PEER_RESULT=$(curl -sf -X POST "$RPC_URL" \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","method":"net_peerCount","params":[],"id":1}' 2>/dev/null || echo '{"error":"no connection"}')
log_info "Peers: $PEER_RESULT"

log_info ""
log_info "Checking QBFT validators..."
VAL_RESULT=$(curl -sf -X POST "$RPC_URL" \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","method":"qbft_getValidatorsByBlockNumber","params":["latest"],"id":1}' 2>/dev/null || echo '{"error":"no connection"}')
log_info "Validators: $VAL_RESULT"

log_info ""
log_info "Waiting for block production (max ${LOCALHOST_BLOCK_WAIT_SECONDS}s)..."
BLOCK_PRODUCED=false
MAX_ATTEMPTS=$(( (LOCALHOST_BLOCK_WAIT_SECONDS + LOCALHOST_BLOCK_POLL_SECONDS - 1) / LOCALHOST_BLOCK_POLL_SECONDS ))
for i in $(seq 1 "$MAX_ATTEMPTS"); do
  BLOCK_RESULT=$(curl -sf -X POST "$RPC_URL" \
    -H "Content-Type: application/json" \
    -d '{"jsonrpc":"2.0","method":"eth_blockNumber","params":[],"id":1}' 2>/dev/null || echo '{"result":"error"}')
  BLOCK_NUM=$(echo "$BLOCK_RESULT" | jq -r '.result // "error"' 2>/dev/null)

  if [[ "$BLOCK_NUM" != "0x0" && "$BLOCK_NUM" != "error" ]]; then
    BLOCK_DEC=$((16#${BLOCK_NUM#0x}))
    log_info "BLOCK PRODUCED: $BLOCK_NUM (decimal: $BLOCK_DEC)"
    BLOCK_PRODUCED=true
    break
  fi
  log_info "  Attempt $i/$MAX_ATTEMPTS: blockNumber=$BLOCK_NUM — waiting ${LOCALHOST_BLOCK_POLL_SECONDS}s..."
  sleep "$LOCALHOST_BLOCK_POLL_SECONDS"
done

if $BLOCK_PRODUCED; then
  log_info ""
  log_info "========================================================================="
  log_info "  QBFT NETWORK RUNNING CORRECTLY"
  log_info "========================================================================="
  log_info "  RPC:         $RPC_URL"
  log_info "  Election:    $ELECTION_ID"
  log_info "  Chain ID:    $CHAIN_ID"
  log_info "  Block:       $BLOCK_NUM"
  log_info ""
  log_info "  To stop:"
  log_info "    ./besu-network.sh --clean"
  log_info "========================================================================="
else
  log_error ""
  log_error "========================================================================="
  log_error "  NO BLOCKS PRODUCED after ${LOCALHOST_BLOCK_WAIT_SECONDS}s"
  log_error "========================================================================="
  log_error "  Diagnostics - validator logs:"
  for role in validator-isego-1 validator-isego-2 validator-empresa validator-auditora; do
    log_error ""
    log_error "  --- $role (last 20 lines) ---"
    docker logs "besu-${ELECTION_ID}-${role}" --tail 20 2>&1 | while IFS= read -r line; do
      echo "    $line"
    done
  done
  exit 1
fi

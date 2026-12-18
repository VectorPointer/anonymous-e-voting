#!/usr/bin/env bash
# =============================================================================
# check-election.sh - Health check a premium Besu election
# =============================================================================
# Usage:
#   ./isego/check-election.sh --config <file> --election-id <id> [--rpc-url <url>]
#
# Checks: web3_clientVersion, eth_chainId, eth_blockNumber,
#         net_peerCount, qbft_getValidatorsByBlockNumber
#
# Output: JSON to stdout. Exit 0 if healthy, 1 if any check fails.
# Private keys are not required.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "$SCRIPT_DIR/../common/lib.sh"

CONFIG_FILE=""
ELECTION_ID=""
RPC_URL_ARG=""

usage() {
  cat <<'USAGE'
Usage: check-election.sh --config <file> --election-id <id> [--rpc-url <url>]

Health-check the Besu network for a premium election.

Required:
  --config <file>  Explicit P22.1 configuration file.
  --election-id    Unique election identifier.

Optional:
  --rpc-url        Besu RPC URL. If omitted, it is derived from the signed manifest.
  --help           Show this help.

Config keys used:
  BESU_BASE_DATA_DIR and related P22.1 base config.

JSON output: { "healthy": true|false, "checks": { ... } }
Exit 0 = healthy, exit 1 = one or more checks failed
USAGE
  exit "${1:-1}"
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --config)      CONFIG_FILE="$2"; shift 2 ;;
    --election-id) ELECTION_ID="$2"; shift 2 ;;
    --rpc-url)     RPC_URL_ARG="$2"; shift 2 ;;
    --help|-h)     usage 0 ;;
    *) usage ;;
  esac
done

[[ -n "$CONFIG_FILE" ]] || die "--config <file> is required. Run with --help."
load_blockchain_vpn_config "$CONFIG_FILE"
[[ -n "$ELECTION_ID" ]] || usage

require_command curl
require_command jq

MANIFEST="$(election_dir "$ELECTION_ID")/election-manifest.json"
require_file "$MANIFEST"

EXPECTED_CHAIN_ID=$(json_field "$MANIFEST" "chainId")

if [[ -n "$RPC_URL_ARG" ]]; then
  RPC_URL="$RPC_URL_ARG"
else
  ISEGO_WG_IP=$(jq -r '.nodes.rpc.host // empty' "$MANIFEST" 2>/dev/null || true)
  if [[ -z "$ISEGO_WG_IP" ]]; then
    ISEGO_WG_IP=$(jq -r '.wireguardPeers[0] // empty' "$MANIFEST" 2>/dev/null || true)
  fi
  [[ -n "$ISEGO_WG_IP" ]] || die "Cannot determine the RPC node IP from the manifest. Use --rpc-url."
  RPC_URL="http://${ISEGO_WG_IP}:8545"
fi

rpc_call() {
  local method="$1" params="${2:-[]}"
  curl -sf --max-time 10 -X POST "$RPC_URL" \
    -H "Content-Type: application/json" \
    -d "{\"jsonrpc\":\"2.0\",\"method\":\"${method}\",\"params\":${params},\"id\":1}" \
    2>/dev/null
}

hex_to_dec() {
  printf '%d\n' "$1" 2>/dev/null || echo "0"
}

HEALTHY=true

CLIENT_VERSION_OK=false
CLIENT_VERSION_VAL="unavailable"

CHAIN_ID_OK=false
CHAIN_ID_EXPECTED="$EXPECTED_CHAIN_ID"
CHAIN_ID_GOT="unavailable"

BLOCK_NUMBER_OK=false
BLOCK_NUMBER_VAL=0

PEER_COUNT_OK=false
PEER_COUNT_VAL=0

VALIDATORS_OK=false
VALIDATORS_COUNT=0
VALIDATORS_LIST="[]"

RPC_REACHABLE=true

RAW_CLIENT=$(rpc_call "web3_clientVersion" "[]") || RPC_REACHABLE=false

if [[ "$RPC_REACHABLE" == "false" ]]; then
  HEALTHY=false
else
  CLIENT_VERSION_VAL=$(printf '%s' "$RAW_CLIENT" | jq -r '.result // "unavailable"')
  if [[ "$CLIENT_VERSION_VAL" != "unavailable" && "$CLIENT_VERSION_VAL" != "null" ]]; then
    CLIENT_VERSION_OK=true
  else
    HEALTHY=false
  fi

  RAW_CHAIN=$(rpc_call "eth_chainId" "[]")
  CHAIN_ID_HEX=$(printf '%s' "$RAW_CHAIN" | jq -r '.result // "0x0"')
  CHAIN_ID_GOT=$(hex_to_dec "$CHAIN_ID_HEX")
  if [[ "$CHAIN_ID_GOT" == "$EXPECTED_CHAIN_ID" ]]; then
    CHAIN_ID_OK=true
  else
    HEALTHY=false
  fi

  RAW_BLOCK=$(rpc_call "eth_blockNumber" "[]")
  BLOCK_HEX=$(printf '%s' "$RAW_BLOCK" | jq -r '.result // "0x0"')
  BLOCK_NUMBER_VAL=$(hex_to_dec "$BLOCK_HEX")
  BLOCK_NUMBER_OK=true

  RAW_PEERS=$(rpc_call "net_peerCount" "[]")
  PEERS_HEX=$(printf '%s' "$RAW_PEERS" | jq -r '.result // "0x0"')
  PEER_COUNT_VAL=$(hex_to_dec "$PEERS_HEX")
  PEER_COUNT_OK=true

  RAW_VALIDATORS=$(rpc_call "qbft_getValidatorsByBlockNumber" '["latest"]')
  VALIDATORS_LIST=$(printf '%s' "$RAW_VALIDATORS" | jq -c '.result // []')
  VALIDATORS_COUNT=$(printf '%s' "$VALIDATORS_LIST" | jq 'length')
  if [[ "$VALIDATORS_COUNT" -gt 0 ]]; then
    VALIDATORS_OK=true
  else
    HEALTHY=false
  fi
fi

jq -n \
  --arg electionId "$ELECTION_ID" \
  --arg rpcUrl "$RPC_URL" \
  --argjson clientVersionOk "$CLIENT_VERSION_OK" \
  --arg clientVersionVal "$CLIENT_VERSION_VAL" \
  --argjson chainIdOk "$CHAIN_ID_OK" \
  --argjson chainIdExpected "$CHAIN_ID_EXPECTED" \
  --argjson chainIdGot "$CHAIN_ID_GOT" \
  --argjson blockNumberOk "$BLOCK_NUMBER_OK" \
  --argjson blockNumberVal "$BLOCK_NUMBER_VAL" \
  --argjson peerCountOk "$PEER_COUNT_OK" \
  --argjson peerCountVal "$PEER_COUNT_VAL" \
  --argjson validatorsOk "$VALIDATORS_OK" \
  --argjson validatorsCount "$VALIDATORS_COUNT" \
  --argjson validatorsList "$VALIDATORS_LIST" \
  --argjson healthy "$HEALTHY" \
  '{
    electionId: $electionId,
    rpcUrl: $rpcUrl,
    checks: {
      clientVersion: { ok: $clientVersionOk, value: $clientVersionVal },
      chainId: { ok: $chainIdOk, expected: $chainIdExpected, got: $chainIdGot },
      blockNumber: { ok: $blockNumberOk, value: $blockNumberVal },
      peerCount: { ok: $peerCountOk, value: $peerCountVal },
      validators: { ok: $validatorsOk, count: $validatorsCount, addresses: $validatorsList }
    },
    healthy: $healthy
  }'

[[ "$HEALTHY" == "true" ]] || exit 1

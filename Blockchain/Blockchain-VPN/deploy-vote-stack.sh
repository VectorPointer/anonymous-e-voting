#!/usr/bin/env bash
# ============================================================================
# deploy-vote-stack.sh — Deploys the VotingContract and configures the Relayer.
#
# Works for both local Besu networks (started with besu-network.sh) and
# deployments against an existing Besu network with real IPs (--skip-besu).
#
# Flow:
#   1. [Optional] Start the local Besu network (skip with --skip-besu);
#   2. Download the election public bundle from the Backend;
#   3. Deploy the VotingContract on the Besu network;
#   4. Register the contracts in the Backend;
#   5. Register the chain in the Relayer registry and reload it.
# ============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WORKSPACE_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"

export BASE_DATA_DIR="${BASE_DATA_DIR:-${XDG_STATE_HOME:-$HOME/.local/state}/pti-project/besu-local}"
DEV_CONFIG="${BESU_DEV_CONFIG:-$SCRIPT_DIR/config/dev.env}"

source "$SCRIPT_DIR/common/lib.sh"

BACKEND_URL="${BACKEND_URL:-http://127.0.0.1:3000}"
PORTAL_ELECTION_ID=""
BESU_ELECTION_ID="${BESU_ELECTION_ID:-local-besu-001}"
RPC_URL="${BESU_RPC_URL:-http://127.10.0.1:${RPC_HTTP_PORT:-8545}}"
RELAYER_ENV_PATH="$WORKSPACE_ROOT/Blockchain/Relayer/.env"
RELAYER_PORT="${RELAYER_PORT:-$(grep '^PORT=' "$RELAYER_ENV_PATH" 2>/dev/null | cut -d= -f2- || echo 4001)}"
RELAYER_REGISTRY_HOST_PATH="${RELAYER_REGISTRY_HOST_PATH:-$WORKSPACE_ROOT/.cache/relayer/registry.json}"
RELAYER_REGISTRY_ENV_PATH="${RELAYER_REGISTRY_ENV_PATH:-../../.cache/relayer/registry.json}"
DEPLOYMENT_OUTPUT=""
MOCK_VERIFIER=false
REUSE_DEPLOYMENT=false
# Besu startup modes:
#   BESU_MODE=skip  → don't touch Besu (network already running; use --skip-besu)
#   BESU_MODE=reuse → start without cleaning (use --reuse-besu)
#   BESU_MODE=clean → clean and start (default when managing Besu locally)
BESU_MODE=clean
OWNER_ADDRESS="${DEPLOY_OWNER_ADDRESS:-}"
THRESHOLD_VALUE="${DEPLOY_THRESHOLD:-}"
AUTHORITIES=()

usage() {
  cat <<'USAGE'
Usage: ./deploy-vote-stack.sh --portal-election-id <uuid> [options]

Deploys the VotingContract and configures the Relayer.

Options:
  --portal-election-id <uuid>   Backend portal election ID (required)
  --backend-url <url>           Backend base URL (default: http://127.0.0.1:3000)
  --besu-election-id <id>       Internal Besu network ID (default: local-besu-001)
  --rpc-url <url>               Besu RPC to use (default: http://127.10.0.1:8545)
  --owner <0x...>               Contract owner (default: deployer RPC)
  --threshold <n>               Tally threshold (default: 1)
  --authority <0x...>           On-chain authority (repeatable; default: deployer)
  --relayer-env <path>          Output path for the Relayer .env
  --deployment-output <path>    JSON path to save the contract deployment
  --mock-verifier               Use MockGroth16Verifier instead of the generated verifier
  --skip-besu                   Don't start Besu (network already running; for real IPs)
  --reuse-besu                  Reuse existing Besu without cleaning
  --reuse-deployment            Don't redeploy; reimport the existing JSON
  --help                        Show this help
USAGE
  exit "${1:-0}"
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --portal-election-id) PORTAL_ELECTION_ID="$2"; shift 2 ;;
    --backend-url)        BACKEND_URL="$2"; shift 2 ;;
    --besu-election-id)   BESU_ELECTION_ID="$2"; shift 2 ;;
    --rpc-url)            RPC_URL="$2"; shift 2 ;;
    --owner)              OWNER_ADDRESS="$2"; shift 2 ;;
    --threshold)          THRESHOLD_VALUE="$2"; shift 2 ;;
    --authority)          AUTHORITIES+=("$2"); shift 2 ;;
    --relayer-env)        RELAYER_ENV_PATH="$2"; shift 2 ;;
    --deployment-output)  DEPLOYMENT_OUTPUT="$2"; shift 2 ;;
    --mock-verifier)      MOCK_VERIFIER=true; shift ;;
    --skip-besu)          BESU_MODE=skip; shift ;;
    --reuse-besu)         BESU_MODE=reuse; shift ;;
    --reuse-deployment)   REUSE_DEPLOYMENT=true; shift ;;
    --help|-h)            usage 0 ;;
    *)                    usage 1 ;;
  esac
done

if [[ -z "$PORTAL_ELECTION_ID" ]]; then
  PORTAL_ELECTION_ID="${ELECTION_UUID:-$(cat "$WORKSPACE_ROOT/.dev-election" 2>/dev/null || true)}"
fi
[[ -n "$PORTAL_ELECTION_ID" ]] || die "--portal-election-id is required (or set ELECTION_UUID / .dev-election file at workspace root)"

require_base_tools
require_command curl
require_command jq
require_command node

if [[ -z "$DEPLOYMENT_OUTPUT" ]]; then
  DEPLOYMENT_OUTPUT="$BASE_DATA_DIR/deployments/${PORTAL_ELECTION_ID}.json"
fi

mkdir -p "$(dirname "$DEPLOYMENT_OUTPUT")" "$(dirname "$RELAYER_ENV_PATH")"
mkdir -p "$(dirname "$RELAYER_REGISTRY_HOST_PATH")"

if [[ -z "${INTERNAL_API_KEY:-}" ]]; then
  BACKEND_ENV_PATH="$WORKSPACE_ROOT/Backend/.env"
  if [[ -f "$BACKEND_ENV_PATH" ]]; then
    INTERNAL_API_KEY="$(grep '^INTERNAL_API_KEY=' "$BACKEND_ENV_PATH" | cut -d= -f2- || true)"
  fi
  if [[ -z "${INTERNAL_API_KEY:-}" ]]; then
    INTERNAL_API_KEY="$(docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' isego-mobile-backend 2>/dev/null \
      | grep '^INTERNAL_API_KEY=' | cut -d= -f2- | head -n1 || true)"
  fi
  if [[ -z "${INTERNAL_API_KEY:-}" ]]; then
    INTERNAL_API_KEY="dev-internal-api-key-change-in-production-min32chars"
  fi
fi

# ========================== Besu startup ==================================
case "$BESU_MODE" in
  clean) "$SCRIPT_DIR/besu-network.sh" --config "$DEV_CONFIG" --clean ;;
  reuse) "$SCRIPT_DIR/besu-network.sh" --config "$DEV_CONFIG" ;;
  skip)  log_info "Skipping Besu startup (--skip-besu)." ;;
esac

# ========================== Backend bundle ================================
BUNDLE_JSON="$(mktemp)"
trap 'rm -f "$BUNDLE_JSON"' EXIT

log_info "Downloading deployment config from Backend..."
DEPLOYMENT_CONFIG_HTTP_STATUS="$(curl -sS -o "$BUNDLE_JSON" -w '%{http_code}' \
  -H "Authorization: Bearer $INTERNAL_API_KEY" \
  -H "X-Caller-Service: devops-script" \
  "$BACKEND_URL/internal/v1/elections/$PORTAL_ELECTION_ID/deployment-config" || true)"
if [[ "$DEPLOYMENT_CONFIG_HTTP_STATUS" != "200" ]]; then
  log_error "Backend rejected deployment-config with HTTP ${DEPLOYMENT_CONFIG_HTTP_STATUS:-curl-error}"
  cat "$BUNDLE_JSON" >&2 || true
  exit 1
fi

UUID_HEX="$(printf '%s' "$PORTAL_ELECTION_ID" | tr -d '-' | tr '[:upper:]' '[:lower:]')"
PROTOCOL_ELECTION_ID="0x$(printf '%064s' "$UUID_HEX" | tr ' ' '0')"
MERKLE_ROOT="$(jq -r '.merkleRoot' "$BUNDLE_JSON")"
SNAPSHOT_HASH="$(jq -r '.snapshotHash' "$BUNDLE_JSON")"
OPEN_TIME="$(jq -r '.openTime' "$BUNDLE_JSON")"
CLOSE_TIME="$(jq -r '.closeTime' "$BUNDLE_JSON")"
CANDIDATE_COUNT="$(jq -r '.candidateCount' "$BUNDLE_JSON")"
TALLY_PUBLIC_KEY="$(jq -r '.tallyPublicKey' "$BUNDLE_JSON")"

[[ "$MERKLE_ROOT" != "null" && -n "$MERKLE_ROOT" ]] || die "Bundle is missing merkleRoot. Freeze the census before deploying the contract."
[[ "$SNAPSHOT_HASH" != "null" && -n "$SNAPSHOT_HASH" ]] || die "Bundle is missing snapshotHash."
[[ "$OPEN_TIME" != "null" && -n "$OPEN_TIME" ]] || die "Bundle is missing openTime."
[[ "$CLOSE_TIME" != "null" && -n "$CLOSE_TIME" ]] || die "Bundle is missing closeTime."
[[ "$CANDIDATE_COUNT" =~ ^[0-9]+$ ]] || die "Invalid candidateCount in bundle"
[[ "$TALLY_PUBLIC_KEY" != "null" && -n "$TALLY_PUBLIC_KEY" ]] || die "Bundle is missing tallyPublicKey"

if [[ ${#AUTHORITIES[@]} -eq 0 && -n "${DEPLOY_AUTHORITIES:-}" ]]; then
  IFS=',' read -r -a AUTHORITIES <<< "$DEPLOY_AUTHORITIES"
fi

if [[ -n "$OWNER_ADDRESS" && ! "$OWNER_ADDRESS" =~ ^0x[0-9a-fA-F]{40}$ ]]; then
  die "--owner / DEPLOY_OWNER_ADDRESS must be a valid Ethereum address"
fi

if [[ -n "$THRESHOLD_VALUE" && ! "$THRESHOLD_VALUE" =~ ^[0-9]+$ ]]; then
  die "--threshold / DEPLOY_THRESHOLD must be a positive integer"
fi

for authority in "${AUTHORITIES[@]}"; do
  [[ -n "$authority" ]] || continue
  if [[ ! "$authority" =~ ^0x[0-9a-fA-F]{40}$ ]]; then
    die "Each --authority / DEPLOY_AUTHORITIES must be a valid Ethereum address"
  fi
done

VERIFIER_SOURCE_PATH="$WORKSPACE_ROOT/Backend/public-artifacts/elections/$PORTAL_ELECTION_ID/crypto-core/Verifier.sol"
VOTE_KEYS_BUNDLE_PATH="$WORKSPACE_ROOT/Backend/public-artifacts/elections/$PORTAL_ELECTION_ID/crypto-core/vote-keys.bundle"
VOTE_KEYS_BUNDLE_ENV_PATH="../Backend/public-artifacts/elections/$PORTAL_ELECTION_ID/crypto-core/vote-keys.bundle"

download_backend_artifact_if_missing() {
  local label="$1" path="$2" url_path="$3"
  if [[ -f "$path" ]]; then
    return 0
  fi
  log_info "$label not found on host; downloading from Backend..."
  mkdir -p "$(dirname "$path")"
  curl -fsSL "$BACKEND_URL$url_path" -o "$path"
}

if ! $MOCK_VERIFIER; then
  download_backend_artifact_if_missing \
    "Verifier.sol" \
    "$VERIFIER_SOURCE_PATH" \
    "/artifacts/elections/$PORTAL_ELECTION_ID/crypto-core/Verifier.sol"
  require_file "$VERIFIER_SOURCE_PATH"
fi
download_backend_artifact_if_missing \
  "vote-keys.bundle" \
  "$VOTE_KEYS_BUNDLE_PATH" \
  "/artifacts/elections/$PORTAL_ELECTION_ID/crypto-core/vote-keys.bundle"
require_file "$VOTE_KEYS_BUNDLE_PATH"

# ========================== Deployer key ================================
# When managing Besu locally, read from the data directory.
# With real IPs, read from DEPLOYER_PRIVATE_KEY directly.
if [[ -z "${DEPLOYER_PRIVATE_KEY:-}" ]]; then
  DEPLOYER_KEY_PATH="$BASE_DATA_DIR/chains/$BESU_ELECTION_ID/rpc/key"
  require_file "$DEPLOYER_KEY_PATH"
  DEPLOYER_PRIVATE_KEY="0x$(tr -d '[:space:]' < "$DEPLOYER_KEY_PATH")"
fi

AUTHORITIES_CSV=""
if [[ ${#AUTHORITIES[@]} -gt 0 ]]; then
  AUTHORITIES_CSV="$(IFS=','; printf '%s' "${AUTHORITIES[*]}")"
fi

# ========================== Contract deployment ===========================
if $REUSE_DEPLOYMENT; then
  require_file "$DEPLOYMENT_OUTPUT"
  log_info "Reusing existing deployment: $DEPLOYMENT_OUTPUT"
else
  log_info "Syncing generated contracts from Circuit-ZK..."
  node "$WORKSPACE_ROOT/Circuit-ZK/scripts/sync-blockchain-contracts.mjs"

  log_info "Deploying VotingContract on $RPC_URL ..."
  LOCALHOST_RPC_URL="$RPC_URL" \
  DEPLOYER_PRIVATE_KEY="$DEPLOYER_PRIVATE_KEY" \
  DEPLOY_OWNER_ADDRESS="$OWNER_ADDRESS" \
  DEPLOY_ELECTION_ID="$PROTOCOL_ELECTION_ID" \
  DEPLOY_MERKLE_ROOT="$MERKLE_ROOT" \
  DEPLOY_SNAPSHOT_HASH="$SNAPSHOT_HASH" \
  DEPLOY_CANDIDATE_COUNT="$CANDIDATE_COUNT" \
  DEPLOY_TALLY_PUBLIC_KEY="$TALLY_PUBLIC_KEY" \
  DEPLOY_THRESHOLD="$THRESHOLD_VALUE" \
  DEPLOY_AUTHORITIES="$AUTHORITIES_CSV" \
  DEPLOY_VOTING_STARTS_AT="$OPEN_TIME" \
  DEPLOY_VOTING_ENDS_AT="$CLOSE_TIME" \
  DEPLOY_MOCK_VERIFIER="$( $MOCK_VERIFIER && echo 1 || echo 0 )" \
  DEPLOY_VERIFIER_SOURCE="${VERIFIER_SOURCE_PATH:-}" \
  DEPLOY_VOTE_KEYS_BUNDLE="$VOTE_KEYS_BUNDLE_PATH" \
  DEPLOY_OUTPUT="$DEPLOYMENT_OUTPUT" \
  node "$WORKSPACE_ROOT/Circuit-ZK/scripts/deploy-localhost.js"
fi

ELECTION_ADDRESS="$(jq -r '.votingContractAddress' "$DEPLOYMENT_OUTPUT")"
[[ "$ELECTION_ADDRESS" != "null" && -n "$ELECTION_ADDRESS" ]] || die "Could not extract votingContractAddress from the deployment"

VERIFIER_ADDRESS="$(jq -r '.verifierAddress' "$DEPLOYMENT_OUTPUT")"
DEPLOY_BLOCK_NUMBER="$(jq -r '.votingContractDeployment.blockNumber' "$DEPLOYMENT_OUTPUT")"
DEPLOY_BLOCK_HASH="$(jq -r '.votingContractDeployment.blockHash' "$DEPLOYMENT_OUTPUT")"
DEPLOY_TX_HASH="$(jq -r '.votingContractDeployment.txHash' "$DEPLOYMENT_OUTPUT")"
DEPLOY_CHAIN_ID="$(jq -r '.chainId' "$DEPLOYMENT_OUTPUT")"
DEPLOY_DEPLOYER="$(jq -r '.deployer' "$DEPLOYMENT_OUTPUT")"
DEPLOY_VERIFIER_KIND="$(jq -r '.verifierKind' "$DEPLOYMENT_OUTPUT")"
RELAYER_CHAIN_REF="premium-${PORTAL_ELECTION_ID}"

TMP_DEPLOYMENT_OUTPUT="$(mktemp)"
jq --arg chainRef "$RELAYER_CHAIN_REF" '. + {chainRef:$chainRef}' "$DEPLOYMENT_OUTPUT" > "$TMP_DEPLOYMENT_OUTPUT"
mv "$TMP_DEPLOYMENT_OUTPUT" "$DEPLOYMENT_OUTPUT"

# ========================== Backend registration ================================
if [[ -n "${INTERNAL_API_KEY:-}" ]]; then
  log_info "Registering deployed contracts in Backend..."
  IMPORT_PAYLOAD="$(jq -n \
    --arg electionContract "$ELECTION_ADDRESS" \
    --arg verifierContract "$VERIFIER_ADDRESS" \
    --arg chainRef "$RELAYER_CHAIN_REF" \
    --arg chainId "$DEPLOY_CHAIN_ID" \
    --argjson blockNumber "$DEPLOY_BLOCK_NUMBER" \
    --arg blockHash "$DEPLOY_BLOCK_HASH" \
    --arg txHash "$DEPLOY_TX_HASH" \
    --arg deployer "$DEPLOY_DEPLOYER" \
    --arg verifierKind "$DEPLOY_VERIFIER_KIND" \
    '{electionContract:$electionContract,verifierContract:$verifierContract,chainRef:$chainRef,chainId:$chainId,blockNumber:$blockNumber,blockHash:$blockHash,txHash:$txHash,deployer:$deployer,verifierKind:$verifierKind}')"

  IMPORT_RESPONSE_BODY="$(mktemp)"
  IMPORT_HTTP_STATUS="$(curl -sS -o "$IMPORT_RESPONSE_BODY" -w '%{http_code}' -X POST \
    -H "Content-Type: application/json" \
    -H "Authorization: Bearer $INTERNAL_API_KEY" \
    -H "X-Caller-Service: devops-script" \
    -d "$IMPORT_PAYLOAD" \
    "$BACKEND_URL/internal/v1/elections/$PORTAL_ELECTION_ID/import-deployed-contracts" || true)"
  if [[ "$IMPORT_HTTP_STATUS" != "200" ]]; then
    log_error "Backend rejected import-deployed-contracts with HTTP ${IMPORT_HTTP_STATUS:-curl-error}"
    cat "$IMPORT_RESPONSE_BODY" >&2 || true
    rm -f "$IMPORT_RESPONSE_BODY"
    exit 1
  fi
  rm -f "$IMPORT_RESPONSE_BODY"
  log_info "Backend updated with electionContract=$ELECTION_ADDRESS"
else
  log_info "INTERNAL_API_KEY not set; skipping import-deployed-contracts in Backend"
fi

# ========================== Relayer registration ================================
RELAYER_KEY_ENV_NAME="LOCALHOST_RELAYER_PRIVATE_KEY"
RELAYER_PID_FILE="$WORKSPACE_ROOT/Blockchain/Relayer/.relayer-dev.pid"
DOCKER_RELAYER_CONTAINER="${DOCKER_RELAYER_CONTAINER:-isego-deploy-relayer}"

if docker inspect "$DOCKER_RELAYER_CONTAINER" >/dev/null 2>&1; then
  REGISTRY_RPC_URL="http://host.docker.internal:8545"
else
  REGISTRY_RPC_URL="$RPC_URL"
fi

# Write Relayer key to .env only when managing Besu locally.
if [[ "$BESU_MODE" != "skip" ]]; then
  node "$WORKSPACE_ROOT/Blockchain/Relayer/scripts/relayer-dev-env.mjs" write-local \
    --env-path "$RELAYER_ENV_PATH" \
    --registry-path "$RELAYER_REGISTRY_ENV_PATH" \
    --relayer-key-name "$RELAYER_KEY_ENV_NAME" \
    --relayer-key-value "$DEPLOYER_PRIVATE_KEY" >/dev/null
fi

"$SCRIPT_DIR/isego/register-relayer-chain.sh" \
  --config "$DEV_CONFIG" \
  --chain-ref "$RELAYER_CHAIN_REF" \
  --tier premium \
  --chain-id "$DEPLOY_CHAIN_ID" \
  --rpc-url "$REGISTRY_RPC_URL" \
  --relayer-key-ref "env:$RELAYER_KEY_ENV_NAME" \
  --registry-path "$RELAYER_REGISTRY_HOST_PATH" \
  --signal-relayer-pid-file "$RELAYER_PID_FILE"

if docker inspect "$DOCKER_RELAYER_CONTAINER" >/dev/null 2>&1; then
  log_info "Relayer Docker detected ($DOCKER_RELAYER_CONTAINER). Recreating to apply new key and registry..."
  docker rm -f "$DOCKER_RELAYER_CONTAINER" >/dev/null 2>&1 || true
  BACKEND_BESU_RPC_URL="http://host.docker.internal:8545" \
  docker compose -p pti-project -f "$WORKSPACE_ROOT/docker/deploy.compose.yml" \
    up -d --no-deps relayer 2>&1 | grep -v "^$" | sed 's/^/  /'
  log_info "Relayer Docker recreated."
elif [[ -f "$RELAYER_PID_FILE" ]]; then
  RELAYER_PID="$(tr -d '[:space:]' < "$RELAYER_PID_FILE" 2>/dev/null || true)"
  if [[ -n "$RELAYER_PID" ]] && kill -0 "$RELAYER_PID" >/dev/null 2>&1; then
    kill -HUP "$RELAYER_PID"
    log_info "SIGHUP sent to Relayer (PID $RELAYER_PID) to reload the registry."
  fi
else
  FALLBACK_PID="$(lsof -tiTCP:"$RELAYER_PORT" -sTCP:LISTEN 2>/dev/null | head -n 1 || true)"
  if [[ -n "$FALLBACK_PID" ]]; then
    if kill -HUP "$FALLBACK_PID" >/dev/null 2>&1; then
      log_info "SIGHUP sent to Relayer (PID $FALLBACK_PID, port $RELAYER_PORT) to reload the registry."
    fi
  fi
fi

cat <<EOF

========================================================================
Vote stack ready
========================================================================
Portal election ID:   $PORTAL_ELECTION_ID
Backend bundle:       $BACKEND_URL/api/elections/$PORTAL_ELECTION_ID/public-bundle
Besu RPC:             $RPC_URL
VotingContract:       $ELECTION_ADDRESS
Deployment JSON:      $DEPLOYMENT_OUTPUT
Relayer registry:     $RELAYER_REGISTRY_HOST_PATH
Verifier mode:        $(if $MOCK_VERIFIER; then printf 'mock'; else printf 'generated'; fi)

Next steps:
  1. The Relayer must remain running. If it wasn't started, start it:
         cd "$WORKSPACE_ROOT/Blockchain/Relayer"
         ./dev.sh start

  2. Verify Relayer health:
         curl -fsS http://127.0.0.1:${RELAYER_PORT}/health
========================================================================
EOF

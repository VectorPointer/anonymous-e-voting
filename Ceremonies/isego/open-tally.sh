#!/usr/bin/env bash
# =============================================================================
# isego/open-tally.sh
#
# ROLE: ISEGO operator.
# CEREMONY: Threshold Decryption (Tally) — second ceremony per election.
#
# What this script does
# ---------------------
#   1. Validates the local Backend has the election in TALLYING / CLOSED
#      state. Closing the election belongs to the election admin role.
#   2. Resolves all ceremony parameters from the Backend
#      (ceremonyId, trusteeIndex/operationalPublicKey per trustee, candidate
#      count, on-chain electionId, registeredVotersCount, tallyPublicKey).
#   3. Verifies the long-lived TrusteeRouter is reachable on its admin port
#      and POSTs `/api/v1/tally` to open a fresh session, replacing any
#      terminal session with the same id.
#   4. Starts the local `isego` trustee (Trustees/src/cli/trustee-tally.ts)
#      and prints the join command external trustees must run.
#
# Why a single ISEGO script
# -------------------------
#   Same reasoning as start-dkg.sh: the TrusteeRouter and the `isego`
#   trustee live in ISEGO infrastructure.  External trustees use the
#   companion external/join-tally.sh.
#
# Security model
# --------------
#   * ROUTER_ADMIN_API_KEY is read from TrusteeRouter/.env on the ISEGO
#     host and used as a Bearer token; it never leaves this script.
#   * Trustees never accept inbound; they connect OUT to the router.
#   * The router enforces per-trustee `allowedIps` from the create payload.
#   * The contract address is loaded from the deployment artifact written
#     by Blockchain-VPN, not from user input.
# =============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=../common/lib.sh
source "$SCRIPT_DIR/../common/lib.sh"

CONFIG_FILE=""
PORTAL_ELECTION_ID=""
TALLY_ID=""
BACKEND_BASE_URL_OVERRIDE=""
ROUTER_PUBLIC_HOST_OVERRIDE=""
ROUTER_HTTP_PORT_OVERRIDE=""
ROUTER_WS_PORT_OVERRIDE=""
ROUTER_ADMIN_HOST_OVERRIDE=""
TRUSTEE_IPS=""
ISEGO_SOURCE_IP=""
CHAIN_REF=""
CHAIN_ID=""
RPC_URL=""
DATA_DIR_OVERRIDE=""
DEPLOYMENT_OUTPUT=""
INSECURE=0

usage() {
  cat <<'USAGE'
Usage: isego/open-tally.sh --config <file> --portal-election-id <uuid> --backend-base-url <url> \
                            --router-public-host <host> \
                            --trustee-ips <empresa,auditoria,isego>

Required:
  --config <file>                    Explicit P22.1 configuration file.
  --portal-election-id <uuid>          Portal election UUID.
  --backend-base-url <url>      Public Backend URL (no /api).
  --router-public-host <host>   Hostname / IP that external trustees use
                                to reach the TrusteeRouter (e.g. WG IP
                                10.10.0.1 or router.isego.example.com).
  --trustee-ips <csv>           One source IP per trustee, in the same
                                order as Backend dkgStatus.trustees.
  --chain-ref <ref>             Operational chain identity for this election.
  --rpc-url <url>               Chain RPC URL used to read ciphertexts.

Optional:
  --tally-id <id>               Tally id (default: tally-<portal-election-id>).
  --chain-id <n>                EVM chainId. If omitted, deployment JSON or BESU_CHAIN_ID is used.
  --router-http-port <n>        Router admin HTTP port. If omitted, config is used.
  --router-ws-port <n>          Router public WS port. If omitted, config is used.
  --router-admin-host <h>       Router admin host as seen from this
                                machine. Admin port is intentionally never exposed publicly.
  --isego-source-ip <ip>        Source IP the local `isego` trustee uses.
  --deployment-output <path>    Voting contract deployment JSON
                                (if omitted, BESU_BASE_DATA_DIR/deployments/<id>.json).
  --data-dir <path>             Override TRUSTEE_DATA_DIR from config.
  --insecure-localhost          Allow http:// / ws:// (dev only).
  --help, -h                    Show this help.

Config keys used:
  BACKEND_BASE_URL, TRUSTEE_DATA_DIR, TRUSTEE_ROUTER_PUBLIC_HOST,
  TRUSTEE_ROUTER_ADMIN_HOST, TRUSTEE_ROUTER_HTTP_PORT, TRUSTEE_ROUTER_WS_PORT,
  ISEGO_TRUSTEE_SOURCE_IP, BACKEND_ENV_FILE, TRUSTEE_ROUTER_ENV_FILE,
  BESU_BASE_DATA_DIR, BESU_RPC_URL, BESU_CHAIN_ID.
USAGE
  exit "${1:-0}"
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --config) CONFIG_FILE="$2"; shift 2 ;;
    --portal-election-id) PORTAL_ELECTION_ID="$2"; shift 2 ;;
    --tally-id) TALLY_ID="$2"; shift 2 ;;
    --backend-base-url) BACKEND_BASE_URL_OVERRIDE="$2"; shift 2 ;;
    --router-public-host) ROUTER_PUBLIC_HOST_OVERRIDE="$2"; shift 2 ;;
    --router-http-port) ROUTER_HTTP_PORT_OVERRIDE="$2"; shift 2 ;;
    --router-ws-port) ROUTER_WS_PORT_OVERRIDE="$2"; shift 2 ;;
    --router-admin-host) ROUTER_ADMIN_HOST_OVERRIDE="$2"; shift 2 ;;
    --trustee-ips) TRUSTEE_IPS="$2"; shift 2 ;;
    --isego-source-ip) ISEGO_SOURCE_IP="$2"; shift 2 ;;
    --chain-ref) CHAIN_REF="$2"; shift 2 ;;
    --chain-id) CHAIN_ID="$2"; shift 2 ;;
    --rpc-url) RPC_URL="$2"; shift 2 ;;
    --deployment-output) DEPLOYMENT_OUTPUT="$2"; shift 2 ;;
    --data-dir) DATA_DIR_OVERRIDE="$2"; shift 2 ;;
    --insecure-localhost) INSECURE=1; export CEREMONIES_INSECURE=1; shift ;;
    --help|-h) usage 0 ;;
    *) usage 1 ;;
  esac
done

# ---- Validate inputs -------------------------------------------------------
[[ -n "$CONFIG_FILE" ]] || die "--config <file> is required. Run with --help."
load_isego_ceremony_config "$CONFIG_FILE"
require_config_var BACKEND_ENV_FILE
require_config_var TRUSTEE_ROUTER_ENV_FILE
require_config_var BESU_BASE_DATA_DIR

if [[ -n "$BACKEND_BASE_URL_OVERRIDE" ]]; then BACKEND_BASE_URL="$BACKEND_BASE_URL_OVERRIDE"; fi
if [[ -n "$ROUTER_PUBLIC_HOST_OVERRIDE" ]]; then ROUTER_PUBLIC_HOST="$ROUTER_PUBLIC_HOST_OVERRIDE"; fi
if [[ -n "$ROUTER_HTTP_PORT_OVERRIDE" ]]; then ROUTER_HTTP_PORT="$ROUTER_HTTP_PORT_OVERRIDE"; fi
if [[ -n "$ROUTER_WS_PORT_OVERRIDE" ]]; then ROUTER_WS_PORT="$ROUTER_WS_PORT_OVERRIDE"; fi
if [[ -n "$ROUTER_ADMIN_HOST_OVERRIDE" ]]; then ROUTER_ADMIN_HOST="$ROUTER_ADMIN_HOST_OVERRIDE"; fi
if [[ -n "$DATA_DIR_OVERRIDE" ]]; then DATA_DIR="$DATA_DIR_OVERRIDE"; else DATA_DIR="$TRUSTEE_DATA_DIR"; fi
if [[ -z "$ISEGO_SOURCE_IP" && -n "${ISEGO_TRUSTEE_SOURCE_IP:-}" ]]; then ISEGO_SOURCE_IP="$ISEGO_TRUSTEE_SOURCE_IP"; fi
if [[ -z "$RPC_URL" && -n "${BESU_RPC_URL:-}" ]]; then RPC_URL="$BESU_RPC_URL"; fi
if [[ -z "$CHAIN_ID" && -n "${BESU_CHAIN_ID:-}" ]]; then CHAIN_ID="$BESU_CHAIN_ID"; fi
BASE_DATA_DIR="$BESU_BASE_DATA_DIR"

require_base_tools
[[ -n "$PORTAL_ELECTION_ID" ]] || die "--portal-election-id is required"
require_uuid "--portal-election-id" "$PORTAL_ELECTION_ID"
[[ -n "$BACKEND_BASE_URL" ]] || die "--backend-base-url is required"
require_secure_http_url "--backend-base-url" "$BACKEND_BASE_URL"
[[ -n "$ROUTER_PUBLIC_HOST" ]] || die "--router-public-host is required"
[[ -n "$TRUSTEE_IPS" ]] || die "--trustee-ips is required"
[[ -n "$CHAIN_REF" ]] || die "--chain-ref is required"
[[ -n "$RPC_URL" ]] || die "--rpc-url is required"
require_rpc_url "--rpc-url" "$RPC_URL"
require_https_url_for_production "--rpc-url" "$RPC_URL"
[[ -n "$ISEGO_SOURCE_IP" ]] || die "--isego-source-ip is required or ISEGO_TRUSTEE_SOURCE_IP must be set in config"
require_file "$BACKEND_ENV_FILE"
require_file "$TRUSTEE_ROUTER_ENV_FILE"
require_dir "$WORKSPACE_ROOT/Ceremonies/Trustees"
mkdir -p "$DATA_DIR"

TALLY_ID="${TALLY_ID:-tally-${PORTAL_ELECTION_ID}}"

# Local admin endpoint we hit from this script.  By design the admin port
# is on loopback / private network only.
ROUTER_ADMIN_BASE="http://${ROUTER_ADMIN_HOST}:${ROUTER_HTTP_PORT}"

# Public WS endpoint external trustees will use.
SCHEME_WS="wss"
if (( INSECURE == 1 )); then SCHEME_WS="ws"; fi
ROUTER_PUBLIC_WS="${SCHEME_WS}://${ROUTER_PUBLIC_HOST}:${ROUTER_WS_PORT}"
ROUTER_LOCAL_WS="ws://${ROUTER_ADMIN_HOST}:${ROUTER_WS_PORT}"

ROUTER_ADMIN_API_KEY="$(read_router_admin_api_key "$TRUSTEE_ROUTER_ENV_FILE")"

# ---- Locate Voting contract deployment ------------------------------------
if [[ -z "$DEPLOYMENT_OUTPUT" ]]; then
  DEPLOYMENT_OUTPUT="$BASE_DATA_DIR/deployments/${PORTAL_ELECTION_ID}.json"
fi
require_file "$DEPLOYMENT_OUTPUT"
CONTRACT_ADDRESS="$(jq -r '.votingContractAddress' "$DEPLOYMENT_OUTPUT")"
[[ "$CONTRACT_ADDRESS" =~ ^0x[0-9a-fA-F]{40}$ ]] \
  || die "Could not read votingContractAddress from $DEPLOYMENT_OUTPUT"
if [[ -z "$CHAIN_ID" ]]; then
  CHAIN_ID="$(jq -r '.chainId // empty' "$DEPLOYMENT_OUTPUT")"
fi
require_positive_int "chainId" "$CHAIN_ID"

# ---- Resolve ceremony parameters from Backend -----------------------------
log_info "Querying backend for election ${PORTAL_ELECTION_ID} ..."
INTERNAL_API_KEY="$(read_backend_internal_api_key "$BACKEND_ENV_FILE")"
ELECTION_JSON="$(backend_get_election "$BACKEND_BASE_URL" "$PORTAL_ELECTION_ID")"
STATE_JSON="$(curl -sS -H "Authorization: Bearer $INTERNAL_API_KEY" \
  -H "X-Caller-Service: devops" \
  "$BACKEND_BASE_URL/internal/v1/elections/$PORTAL_ELECTION_ID/state" || echo null)"

ELECTION_HEX="$(echo "$ELECTION_JSON" | jq -r '.protocolElectionId')"
CEREMONY_ID="$(echo "$ELECTION_JSON" | jq -r '.dkgStatus.ceremonyId // empty')"
THRESHOLD="$(echo "$ELECTION_JSON" | jq -r '.dkgStatus.threshold // empty')"
TRUSTEE_COUNT="$(echo "$ELECTION_JSON" | jq -r '.dkgStatus.trustees | length')"
CANDIDATE_COUNT="$(echo "$ELECTION_JSON" | jq -r '.artifactsConfig.candidateCount // (.options | length)')"
TALLY_PUBLIC_KEY="$(echo "$ELECTION_JSON" | jq -r '.dkgStatus.tallyPublicKey // empty')"
MAX_VOTERS="$(echo "$ELECTION_JSON" | jq -r '.registeredVotersCount // 0')"
CURRENT_STATE="$(echo "$STATE_JSON" | jq -r '.state')"

is_hex32 "$ELECTION_HEX" || die "Backend returned malformed protocolElectionId: $ELECTION_HEX"
[[ -n "$CEREMONY_ID" ]] || die "Backend has no DKG ceremony imported for this election"
require_positive_int "dkgStatus.threshold" "$THRESHOLD"
[[ "$TRUSTEE_COUNT" -ge "$THRESHOLD" ]] || die "Backend reports fewer trustees ($TRUSTEE_COUNT) than threshold ($THRESHOLD)"
[[ -n "$TALLY_PUBLIC_KEY" ]] || die "Backend has no tallyPublicKey — re-import the DKG artifact first"
require_positive_int "registeredVotersCount" "$MAX_VOTERS"

IFS=',' read -r -a TRUSTEE_IP_ARRAY <<< "$TRUSTEE_IPS"
[[ "${#TRUSTEE_IP_ARRAY[@]}" -eq "$TRUSTEE_COUNT" ]] \
  || die "--trustee-ips has ${#TRUSTEE_IP_ARRAY[@]} entries; backend declares $TRUSTEE_COUNT trustees"

# ---- Validate election state ----------------------------------------------
case "$CURRENT_STATE" in
  TALLYING)
    log_info "Election is in TALLYING; opening tally session."
    ;;
  CLOSED)
    log_info "Election already CLOSED; opening an audit rerun session without changing state."
    ;;
  VOTING)
    die "Election is in VOTING. The election admin must close it first from the portal."
    ;;
  *)
    die "Election is in state $CURRENT_STATE; tally requires TALLYING or CLOSED."
    ;;
esac

# ---- Verify TrusteeRouter is up -------------------------------------------
log_info "Checking TrusteeRouter health at ${ROUTER_ADMIN_BASE}/health ..."
curl -fsS --max-time 3 "${ROUTER_ADMIN_BASE}/health" >/dev/null \
  || die "TrusteeRouter is not reachable at ${ROUTER_ADMIN_BASE}/health. Start it first: cd TrusteeRouter && npm start"

# ---- Build trustees array with allowedIps ---------------------------------
TRUSTEES_JSON="$(
  echo "$ELECTION_JSON" | jq -c --argjson ips "$(printf '%s\n' "${TRUSTEE_IP_ARRAY[@]}" | jq -R . | jq -s .)" '
    [.dkgStatus.trustees[] | . as $t | {
      trusteeId: $t.trusteeId,
      trusteeIndex: $t.trusteeIndex,
      operationalPublicKey: $t.operationalPublicKey,
      allowedIps: [$ips[$t.trusteeIndex - 1]]
    }]
  '
)"
[[ -n "$TRUSTEES_JSON" ]] || die "Failed to build trustees array"

CREATE_PAYLOAD="$(jq -n \
  --arg tallyId "$TALLY_ID" \
  --arg portalElectionId "$PORTAL_ELECTION_ID" \
  --arg protocolElectionId "$ELECTION_HEX" \
  --arg ceremonyId "$CEREMONY_ID" \
  --arg chainRef "$CHAIN_REF" \
  --arg rpcUrl "$RPC_URL" \
  --arg contractAddress "$CONTRACT_ADDRESS" \
  --arg tallyPublicKey "$TALLY_PUBLIC_KEY" \
  --argjson chainId "$CHAIN_ID" \
  --argjson threshold "$THRESHOLD" \
  --argjson candidateCount "$CANDIDATE_COUNT" \
  --argjson maxVoters "$MAX_VOTERS" \
  --argjson trustees "$TRUSTEES_JSON" \
  '{tallyId:$tallyId, portalElectionId:$portalElectionId, protocolElectionId:$protocolElectionId,
    ceremonyId:$ceremonyId, chain:{chainRef:$chainRef, chainId:$chainId, rpcUrl:$rpcUrl},
    threshold:$threshold, candidateCount:$candidateCount,
    maxVoters:$maxVoters, contractAddress:$contractAddress,
    tallyPublicKey:$tallyPublicKey, trustees:$trustees}'
)"

# ---- Open (or replace) tally session at the router ------------------------
CREATE_RESPONSE_BODY="$(mktemp)"
cleanup_create_response() {
  rm -f "$CREATE_RESPONSE_BODY"
}
trap cleanup_create_response EXIT

post_create() {
  local status
  : > "$CREATE_RESPONSE_BODY"
  status="$(curl -sS -o "$CREATE_RESPONSE_BODY" -w '%{http_code}' \
    -X POST "${ROUTER_ADMIN_BASE}/api/v1/tally" \
    -H "Authorization: Bearer ${ROUTER_ADMIN_API_KEY}" \
    -H 'Content-Type: application/json' \
    -d "$CREATE_PAYLOAD")"
  echo "$status"
}

log_info "Opening tally session $TALLY_ID at the router ..."
STATUS="$(post_create | head -n 1)"
if [[ "$STATUS" == "409" ]]; then
  MESSAGE="$(jq -r '.message? // empty' "$CREATE_RESPONSE_BODY" 2>/dev/null || true)"
  if [[ "$MESSAGE" == *"already exists"* ]]; then
    log_info "Existing terminal session found; replacing ..."
    DEL="$(curl -sS -o /dev/null -w '%{http_code}' \
      -H "Authorization: Bearer ${ROUTER_ADMIN_API_KEY}" \
      -X DELETE "${ROUTER_ADMIN_BASE}/api/v1/tally/${TALLY_ID}")"
    [[ "$DEL" == "204" ]] || die "Could not delete previous session (HTTP $DEL). Restart the TrusteeRouter."
    STATUS="$(post_create | head -n 1)"
  fi
fi
if [[ "$STATUS" != "201" ]]; then
  MESSAGE="$(jq -r '.message? // empty' "$CREATE_RESPONSE_BODY" 2>/dev/null || true)"
  CODE="$(jq -r '.code? // empty' "$CREATE_RESPONSE_BODY" 2>/dev/null || true)"
  if [[ -n "$MESSAGE" && -n "$CODE" ]]; then
    die "Could not create tally session (HTTP $STATUS, $CODE): $MESSAGE"
  fi
  cat "$CREATE_RESPONSE_BODY" >&2 2>/dev/null || true
  die "Could not create tally session (HTTP $STATUS)."
fi

# ---- Print join commands for external trustees ----------------------------
external_config_for() {
  case "$1" in
    empresa) printf './external/company.env' ;;
    auditor|auditoria|auditora) printf './external/auditor.env' ;;
    *) printf './external/%s.env' "$1" ;;
  esac
}

join_lines=()
i=0
while IFS= read -r tid; do
  if [[ "$tid" != "isego" ]]; then
    config_hint="$(external_config_for "$tid")"
    join_lines+=(
      "  ./Ceremonies/external/join-tally.sh \\"
      "    --config ${config_hint} \\"
      "    --portal-election-id ${PORTAL_ELECTION_ID} \\"
      "    --tally-id ${TALLY_ID} \\"
      "    --trustee-id ${tid} \\"
      "    --backend-base-url ${BACKEND_BASE_URL} \\"
      "    --router-url ${ROUTER_PUBLIC_WS}"
      ""
    )
  fi
  i=$((i + 1))
done < <(echo "$ELECTION_JSON" | jq -r '.dkgStatus.trustees[].trusteeId')

print_box "External trustees: run the command for your role" "${join_lines[@]}"

# ---- Launch local isego trustee -------------------------------------------
ISEGO_TRUSTEE_INDEX="$(echo "$ELECTION_JSON" | jq -r '.dkgStatus.trustees[] | select(.trusteeId=="isego") | .trusteeIndex')"
[[ -n "$ISEGO_TRUSTEE_INDEX" ]] || die "Backend trustees list does not include 'isego'"

log_info "Starting local trustee 'isego' (index $ISEGO_TRUSTEE_INDEX) ..."
ceremonies_install_cleanup_trap
pushd "$WORKSPACE_ROOT/Ceremonies/Trustees" >/dev/null
export PORTAL_ELECTION_ID
TALLY_ID="$TALLY_ID" \
PROTOCOL_ELECTION_ID="$ELECTION_HEX" \
CEREMONY_ID="$CEREMONY_ID" \
TRUSTEE_ID="isego" \
TRUSTEE_INDEX="$ISEGO_TRUSTEE_INDEX" \
THRESHOLD="$THRESHOLD" \
TRUSTEE_COUNT="$TRUSTEE_COUNT" \
CANDIDATE_COUNT="$CANDIDATE_COUNT" \
ROUTER_WS_URL="$ROUTER_LOCAL_WS" \
TRUSTEE_SOURCE_IP="$ISEGO_SOURCE_IP" \
DATA_DIR="$DATA_DIR/isego" \
  npm --silent run tally:trustee &
ISEGO_PID=$!
popd >/dev/null
ceremonies_track_pid "$ISEGO_PID"

if ! wait "$ISEGO_PID"; then
  die "Local trustee 'isego' exited with non-zero status. Inspect the router and trustee logs."
fi

log_info "Tally $TALLY_ID finished. Result imported to backend by the router."

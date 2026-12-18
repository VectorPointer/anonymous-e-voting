#!/usr/bin/env bash
# =============================================================================
# run-tally.sh
#
# Wrapper that runs the full tally ceremony flow — ISEGO admin
# + all external trustees — on a single machine or with real IPs.
#
# Invokes `isego/open-tally.sh` and `external/join-tally.sh`; contains
# no business logic.
#
# Usage with loopback IPs (dev):
#   ./run-tally.sh --portal-election-id <uuid> --insecure
#
# Usage with real IPs:
#   ./run-tally.sh --portal-election-id <uuid> \
#     --trustee-ips 10.0.1.1,10.0.1.2,10.0.1.3 \
#     --public-host 10.0.0.1 \
#     --rpc-url http://10.0.0.1:8545
#
# For internet operation with separate machines:
#   * ISEGO operator runs   isego/open-tally.sh   (their machine)
#   * Each trustee runs     external/join-tally.sh (their machine)
# =============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=common/lib.sh
source "$SCRIPT_DIR/common/lib.sh"

CEREMONY_CONFIG="${CEREMONY_CONFIG:-$SCRIPT_DIR/config/dev.env}"

PORTAL_ELECTION_ID=""
TALLY_ID=""
BACKEND_BASE_URL="${BACKEND_BASE_URL:-http://127.0.0.1:3000}"
ROUTER_HTTP_PORT="${ROUTER_HTTP_PORT:-5001}"
ROUTER_WS_PORT="${ROUTER_WS_PORT:-8090}"
TRUSTEE_IPS_DEFAULT="127.0.0.11,127.0.0.12,127.0.0.13"
TRUSTEE_IPS="${TRUSTEE_IPS:-$TRUSTEE_IPS_DEFAULT}"
TRUSTEE_IPS_EXPLICIT=0
DEPLOYMENT_OUTPUT=""
CHAIN_REF=""
CHAIN_ID=""
RPC_URL="${BESU_RPC_URL:-http://127.10.0.1:8545}"
PUBLIC_HOST="127.0.0.1"
INSECURE=false

usage() {
  cat <<'USAGE'
Usage: ./run-tally.sh --portal-election-id <uuid> [options]

Options:
  --portal-election-id <uuid> Portal election UUID (required).
  --tally-id <id>             Default: tally-<portal-election-id>.
  --backend-base-url <url>    Default: http://127.0.0.1:3000.
  --router-http-port <n>      Router admin port (default: 5001).
  --router-ws-port <n>        Router public WS port (default: 8090).
  --trustee-ips <csv>         Trustee IPs (default: 127.0.0.x for loopback IPs).
  --deployment-output <p>     VotingContract deployment JSON.
  --chain-ref <ref>           Operational chain identity (default: premium-<uuid>).
  --chain-id <n>              EVM chainId (default: from deployment JSON).
  --rpc-url <url>             Chain RPC URL (default: BESU_RPC_URL or local Besu).
  --public-host <host>        Public IP/hostname of the router (default: 127.0.0.1).
  --config <path>             Ceremony config file.
  --insecure                  Disable TLS/IP validation (for loopback IPs).
  --help, -h                  Show this help.
USAGE
  exit "${1:-0}"
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --portal-election-id) PORTAL_ELECTION_ID="$2"; shift 2 ;;
    --tally-id)           TALLY_ID="$2"; shift 2 ;;
    --backend-base-url)   BACKEND_BASE_URL="$2"; shift 2 ;;
    --router-http-port)   ROUTER_HTTP_PORT="$2"; shift 2 ;;
    --router-ws-port)     ROUTER_WS_PORT="$2"; shift 2 ;;
    --trustee-ips)        TRUSTEE_IPS="$2"; TRUSTEE_IPS_EXPLICIT=1; shift 2 ;;
    --deployment-output)  DEPLOYMENT_OUTPUT="$2"; shift 2 ;;
    --chain-ref)          CHAIN_REF="$2"; shift 2 ;;
    --chain-id)           CHAIN_ID="$2"; shift 2 ;;
    --rpc-url)            RPC_URL="$2"; shift 2 ;;
    --public-host)        PUBLIC_HOST="$2"; shift 2 ;;
    --config)             CEREMONY_CONFIG="$2"; shift 2 ;;
    --insecure)           INSECURE=true; shift ;;
    --help|-h)            usage 0 ;;
    *)                    usage 1 ;;
  esac
done

if [[ -z "$PORTAL_ELECTION_ID" ]]; then
  PORTAL_ELECTION_ID="${ELECTION_UUID:-$(cat "$SCRIPT_DIR/../.dev-election" 2>/dev/null || true)}"
fi
[[ -n "$PORTAL_ELECTION_ID" ]] || die "--portal-election-id is required (or set ELECTION_UUID / .dev-election)"
require_base_tools
require_uuid "--portal-election-id" "$PORTAL_ELECTION_ID"
require_rpc_url "--rpc-url" "$RPC_URL"
[[ -z "$CHAIN_ID" ]] || require_positive_int "--chain-id" "$CHAIN_ID"
TALLY_ID="${TALLY_ID:-tally-${PORTAL_ELECTION_ID}}"
CHAIN_REF="${CHAIN_REF:-premium-${PORTAL_ELECTION_ID}}"

INTERNAL_API_KEY="$(read_backend_internal_api_key)"
STATE_PRE="$(curl -sS -H "Authorization: Bearer $INTERNAL_API_KEY" \
  -H "X-Caller-Service: devops" \
  "$BACKEND_BASE_URL/internal/v1/elections/$PORTAL_ELECTION_ID/state" | jq -r '.state')"
if [[ "$STATE_PRE" == "VOTING" ]]; then
  die "Election is still VOTING. The election admin must close it first from the portal."
fi

# Detect loopback aliases as the DKG wrapper does.
loopback_aliases_work() {
  local first_ip
  IFS=',' read -r first_ip _ <<< "$1"
  node --input-type=module -e "
    import net from 'node:net';
    const s = net.createConnection({ host: 'localhost', port: 65535, localAddress: '${first_ip}' });
    s.once('connect', () => { s.destroy(); process.exit(0); });
    s.once('error', (e) => process.exit(e.code === 'ECONNREFUSED' ? 0 : 1));
    setTimeout(() => { s.destroy(); process.exit(1); }, 500);
  " 2>/dev/null
}

if ! loopback_aliases_work "$TRUSTEE_IPS"; then
  log_warn "Loopback aliases unavailable; collapsing every trustee allowedIp to 127.0.0.1."
  IFS=',' read -r -a TIP_ARR <<< "$TRUSTEE_IPS"
  TRUSTEE_IPS=""
  for _ in "${TIP_ARR[@]}"; do TRUSTEE_IPS="${TRUSTEE_IPS:+${TRUSTEE_IPS},}127.0.0.1"; done
fi

ceremonies_install_cleanup_trap

# ---- Ensure TrusteeRouter is running ----------------------------------------
# In production ISEGO manages it as a systemd service and open-tally.sh opens
# a session against it. In development this wrapper starts it on demand and
# stops it on exit. If it is already running (started manually) it is reused.
ROUTER_OWNED=0
ensure_trustee_router_running() {
  local health_url="http://127.0.0.1:${ROUTER_HTTP_PORT}/health"
  if curl -fsS --max-time 1 "$health_url" >/dev/null 2>&1; then
    log_info "TrusteeRouter already running on :${ROUTER_HTTP_PORT}; reusing it."
    return
  fi
  require_dir "$WORKSPACE_ROOT/Ceremonies/TrusteeRouter"
  mkdir -p "$WORKSPACE_ROOT/Ceremonies/TrusteeRouter/data"
  local ROUTER_TSX; ROUTER_TSX="$(router_tsx)"
  log_info "Starting TrusteeRouter on :${ROUTER_HTTP_PORT} (will be stopped on exit) ..."
  pushd "$WORKSPACE_ROOT/Ceremonies/TrusteeRouter" >/dev/null
  ROUTER_HTTP_PORT="$ROUTER_HTTP_PORT" ROUTER_WS_PORT="$ROUTER_WS_PORT" \
    "$ROUTER_TSX" src/server.ts >"$WORKSPACE_ROOT/Ceremonies/TrusteeRouter/data/router.log" 2>&1 &
  local router_pid=$!
  popd >/dev/null
  ceremonies_track_pid "$router_pid"
  ROUTER_OWNED=1
  local i
  for i in $(seq 1 60); do
    if curl -fsS --max-time 1 "$health_url" >/dev/null 2>&1; then
      log_info "TrusteeRouter healthy."
      return
    fi
    if ! kill -0 "$router_pid" 2>/dev/null; then
      log_error "TrusteeRouter exited before becoming ready. See TrusteeRouter/data/router.log"
      tail -n 40 "$WORKSPACE_ROOT/Ceremonies/TrusteeRouter/data/router.log" >&2 2>/dev/null || true
      exit 1
    fi
    sleep 1
  done
  die "TrusteeRouter did not become ready on :${ROUTER_HTTP_PORT} within 60s."
}
ensure_trustee_router_running

# Fetch the election from the backend to derive trustee metadata.
ELECTION_JSON_PRE="$(backend_get_election "$BACKEND_BASE_URL" "$PORTAL_ELECTION_ID")"
mapfile -t __TIDS_PRE < <(echo "$ELECTION_JSON_PRE" | jq -r '.dkgStatus.trustees[].trusteeId')

# Auto-derive TRUSTEE_IPS from the number of trustees when not passed explicitly.
if (( TRUSTEE_IPS_EXPLICIT == 0 )); then
  __AUTO_IPS=()
  for __i in "${!__TIDS_PRE[@]}"; do
    __AUTO_IPS+=("127.0.0.1")
  done
  TRUSTEE_IPS="$(IFS=','; echo "${__AUTO_IPS[*]}")"
  unset __AUTO_IPS
fi

IFS=',' read -r -a __TIPS_PRE <<< "$TRUSTEE_IPS"
ISEGO_SOURCE_IP="127.0.0.1"
for __i in "${!__TIDS_PRE[@]}"; do
  if [[ "${__TIDS_PRE[$__i]}" == "isego" ]]; then
    ISEGO_SOURCE_IP="${__TIPS_PRE[$__i]:-127.0.0.1}"
    break
  fi
done
unset __TIDS_PRE __TIPS_PRE __i ELECTION_JSON_PRE

# ---- Start ISEGO admin + isego trustee -------------------------------------
log_info "Spawning ISEGO side (open tally + isego trustee) ..."
isego_args=(
  --config "$CEREMONY_CONFIG"
  --portal-election-id "$PORTAL_ELECTION_ID"
  --tally-id "$TALLY_ID"
  --backend-base-url "$BACKEND_BASE_URL"
  --router-public-host "$PUBLIC_HOST"
  --router-http-port "$ROUTER_HTTP_PORT"
  --router-ws-port "$ROUTER_WS_PORT"
  --trustee-ips "$TRUSTEE_IPS"
  --isego-source-ip "$ISEGO_SOURCE_IP"
  --chain-ref "$CHAIN_REF"
  --rpc-url "$RPC_URL"
)
$INSECURE && isego_args+=(--insecure-localhost)
[[ -n "$CHAIN_ID" ]] && isego_args+=(--chain-id "$CHAIN_ID")
[[ -n "$DEPLOYMENT_OUTPUT" ]] && isego_args+=(--deployment-output "$DEPLOYMENT_OUTPUT")

"$SCRIPT_DIR/isego/open-tally.sh" "${isego_args[@]}" &
ISEGO_PID=$!
ceremonies_track_pid "$ISEGO_PID"

# Wait for the router to accept the session before external trustees join.
router_scheme="wss"
$INSECURE && router_scheme="ws"
router_url="${router_scheme}://${PUBLIC_HOST}:${ROUTER_WS_PORT}"
log_info "Waiting for tally session at the router ..."
for _ in $(seq 1 60); do
  status="$(curl -sS -o /dev/null -w '%{http_code}' "http://127.0.0.1:${ROUTER_HTTP_PORT}/api/v1/tally/${TALLY_ID}" || echo 000)"
  if [[ "$status" == "200" ]]; then
    log_info "Router has session $TALLY_ID."
    break
  fi
  if ! kill -0 "$ISEGO_PID" 2>/dev/null; then
    die "ISEGO side exited before the tally session was opened."
  fi
  sleep 1
done

# ---- Resolve trustee list from the backend ---------------------------------
ELECTION_JSON="$(backend_get_election "$BACKEND_BASE_URL" "$PORTAL_ELECTION_ID")"
mapfile -t TRUSTEE_IDS_ARR < <(echo "$ELECTION_JSON" | jq -r '.dkgStatus.trustees[].trusteeId')
IFS=',' read -r -a TRUSTEE_IPS_ARR <<< "$TRUSTEE_IPS"
[[ "${#TRUSTEE_IDS_ARR[@]}" -eq "${#TRUSTEE_IPS_ARR[@]}" ]] \
  || die "Trustee count mismatch: backend declares ${#TRUSTEE_IDS_ARR[@]}, --trustee-ips has ${#TRUSTEE_IPS_ARR[@]}."

EXTERNAL_PIDS=()
for idx in "${!TRUSTEE_IDS_ARR[@]}"; do
  tid="${TRUSTEE_IDS_ARR[$idx]}"
  [[ "$tid" == "isego" ]] && continue
  src_ip="${TRUSTEE_IPS_ARR[$idx]}"
  log_info "Spawning external tally trustee '$tid' (source IP $src_ip) ..."
  ext_args=(
    --config "$CEREMONY_CONFIG"
    --portal-election-id "$PORTAL_ELECTION_ID"
    --tally-id "$TALLY_ID"
    --trustee-id "$tid"
    --backend-base-url "$BACKEND_BASE_URL"
    --router-url "$router_url"
    --source-ip "$src_ip"
    --data-dir "$WORKSPACE_ROOT/Ceremonies/Trustees/data/$tid"
  )
  $INSECURE && ext_args+=(--insecure-localhost)
  "$SCRIPT_DIR/external/join-tally.sh" "${ext_args[@]}" &
  EXTERNAL_PIDS+=("$!")
  ceremonies_track_pid "$!"
done

EXIT_CODE=0
for pid in "${EXTERNAL_PIDS[@]}" "$ISEGO_PID"; do
  if ! wait "$pid"; then
    EXIT_CODE=1
  fi
done

[[ "$EXIT_CODE" == 0 ]] || die "At least one tally participant exited with errors."
log_info "Tally $TALLY_ID finished. Result imported by the router."

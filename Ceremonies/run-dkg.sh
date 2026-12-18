#!/usr/bin/env bash
# =============================================================================
# run-dkg.sh
#
# Wrapper that runs the full DKG ceremony flow — ISEGO infra +
# all external trustees — on a single machine or against real IPs.
#
# Invokes the same scripts as a real deployment (`isego/start-dkg.sh` and
# `external/join-dkg.sh`); contains no business logic.
#
# Usage with loopback IPs (dev):
#   ./run-dkg.sh --portal-election-id <uuid> --insecure
#
# Usage with real IPs:
#   ./run-dkg.sh --portal-election-id <uuid> \
#     --trustee-ips 10.0.1.1,10.0.1.2,10.0.1.3 \
#     --public-host 10.0.0.1
#
# For internet operation with separate machines:
#   * ISEGO operator runs   isego/start-dkg.sh   (their machine)
#   * Each trustee runs     external/join-dkg.sh (their machine)
# =============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=common/lib.sh
source "$SCRIPT_DIR/common/lib.sh"

CEREMONY_CONFIG="${CEREMONY_CONFIG:-$SCRIPT_DIR/config/dev.env}"

PORTAL_ELECTION_ID=""
THRESHOLD=2
TRUSTEE_IDS="empresa,auditoria,isego"
TRUSTEE_IPS_DEFAULT="127.0.0.11,127.0.0.12,127.0.0.13"
TRUSTEE_IPS="${TRUSTEE_IPS:-$TRUSTEE_IPS_DEFAULT}"
RELAY_PORT="8080"
BACKEND_BASE_URL="${BACKEND_BASE_URL:-http://127.0.0.1:3000}"
PUBLIC_HOST="127.0.0.1"
INSECURE=false

usage() {
  cat <<'USAGE'
Usage: ./run-dkg.sh --portal-election-id <uuid> [options]

Options:
  --portal-election-id <uuid>  Portal election UUID (required).
  --threshold <n>              Default: 2.
  --trustee-ids <csv>          Default: empresa,auditoria,isego.
  --trustee-ips <csv>          Trustee IPs (default: 127.0.0.x for loopback IPs).
  --relay-port <n>             Default: 8080.
  --backend-base-url <url>     Default: http://127.0.0.1:3000.
  --public-host <host>         Public IP/hostname of the relay (default: 127.0.0.1).
  --config <path>              Ceremony config file.
  --insecure                   Disable TLS/IP validation (for loopback IPs).
  --help, -h                   Show this help.
USAGE
  exit "${1:-0}"
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --portal-election-id) PORTAL_ELECTION_ID="$2"; shift 2 ;;
    --threshold)          THRESHOLD="$2"; shift 2 ;;
    --trustee-ids)        TRUSTEE_IDS="$2"; shift 2 ;;
    --trustee-ips)        TRUSTEE_IPS="$2"; shift 2 ;;
    --relay-port)         RELAY_PORT="$2"; shift 2 ;;
    --backend-base-url)   BACKEND_BASE_URL="$2"; shift 2 ;;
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
require_uuid "--portal-election-id" "$PORTAL_ELECTION_ID"
require_positive_int "--threshold" "$THRESHOLD"
assert_tcp_port_free "DKG relay" "127.0.0.1" "$RELAY_PORT"
TRUSTEES_TSX="$(trustees_tsx)"

ensure_backend_https_proxy() {
  [[ -n "${BACKEND_HTTPS_PROXY_TARGET:-}" ]] || return 0
  local proxy_port="${BACKEND_HTTPS_PROXY_PORT:-3443}"
  local cert_file="${BACKEND_HTTPS_PROXY_CERT_FILE:-}"
  local key_file="${BACKEND_HTTPS_PROXY_KEY_FILE:-}"
  [[ -n "$cert_file" ]] || die "BACKEND_HTTPS_PROXY_CERT_FILE is required when BACKEND_HTTPS_PROXY_TARGET is set"
  [[ -n "$key_file" ]] || die "BACKEND_HTTPS_PROXY_KEY_FILE is required when BACKEND_HTTPS_PROXY_TARGET is set"
  require_file "$cert_file"
  require_file "$key_file"

  if curl -fsS --max-time 1 "${BACKEND_BASE_URL}/health" >/dev/null 2>&1; then
    log_info "Backend HTTPS proxy already reachable at $BACKEND_BASE_URL."
    return 0
  fi

  log_info "Starting Backend HTTPS proxy at $BACKEND_BASE_URL -> $BACKEND_HTTPS_PROXY_TARGET ..."
  pushd "$WORKSPACE_ROOT/Ceremonies/Trustees" >/dev/null
  BACKEND_HTTPS_PROXY_PORT="$proxy_port" \
  BACKEND_HTTPS_PROXY_TARGET="$BACKEND_HTTPS_PROXY_TARGET" \
  BACKEND_HTTPS_PROXY_CERT_FILE="$cert_file" \
  BACKEND_HTTPS_PROXY_KEY_FILE="$key_file" \
    "$TRUSTEES_TSX" src/cli/backend-https-proxy.ts >"$WORKSPACE_ROOT/Ceremonies/Trustees/data/backend-https-proxy.log" 2>&1 &
  local proxy_pid=$!
  popd >/dev/null
  ceremonies_track_pid "$proxy_pid"

  for _ in $(seq 1 30); do
    if curl -fsS --max-time 1 "${BACKEND_BASE_URL}/health" >/dev/null 2>&1; then
      log_info "Backend HTTPS proxy healthy."
      return 0
    fi
    if ! kill -0 "$proxy_pid" 2>/dev/null; then
      log_error "Backend HTTPS proxy exited before becoming ready. See Ceremonies/Trustees/data/backend-https-proxy.log"
      tail -n 40 "$WORKSPACE_ROOT/Ceremonies/Trustees/data/backend-https-proxy.log" >&2 2>/dev/null || true
      exit 1
    fi
    sleep 1
  done

  die "Backend HTTPS proxy did not become ready at $BACKEND_BASE_URL."
}

ceremonies_install_cleanup_trap
ensure_backend_https_proxy

require_base_tools
log_info "Portal election ID: $PORTAL_ELECTION_ID"
log_info "Fetching protocol election ID from Backend..."
PROTOCOL_ELECTION_ID="$(fetch_protocol_election_id "$BACKEND_BASE_URL" "$PORTAL_ELECTION_ID")"
log_info "Protocol election ID: $PROTOCOL_ELECTION_ID"

# Detect whether loopback aliases are available. If not (typical on Linux),
# collapse all IPs to 127.0.0.1 with IP authentication disabled.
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
  log_warn "Loopback aliases unavailable; using 127.0.0.1 with RELAY_DEV_SKIP_IP_AUTH=1."
  IFS=',' read -r -a TID_ARR <<< "$TRUSTEE_IDS"
  TRUSTEE_IPS=""
  for _ in "${TID_ARR[@]}"; do TRUSTEE_IPS="${TRUSTEE_IPS:+${TRUSTEE_IPS},}127.0.0.1"; done
  export RELAY_DEV_SKIP_IP_AUTH=1
fi

CEREMONY_ID="dkg-${PORTAL_ELECTION_ID}"
ceremonies_install_cleanup_trap

# Resolve the source IP for the ISEGO trustee to match the allowedIps
# slot the relay enforces.
IFS=',' read -r -a __TID_ARR <<< "$TRUSTEE_IDS"
IFS=',' read -r -a __TIP_ARR <<< "$TRUSTEE_IPS"
ISEGO_SOURCE_IP="127.0.0.1"
for __i in "${!__TID_ARR[@]}"; do
  if [[ "${__TID_ARR[$__i]}" == "isego" ]]; then
    ISEGO_SOURCE_IP="${__TIP_ARR[$__i]}"
    break
  fi
done
unset __TID_ARR __TIP_ARR __i

# ---- Start ISEGO infra + isego trustee in background -----------------------
log_info "Spawning ISEGO side (relay + isego trustee) ..."
isego_args=(
  --config "$CEREMONY_CONFIG"
  --portal-election-id "$PORTAL_ELECTION_ID"
  --ceremony-id "$CEREMONY_ID"
  --threshold "$THRESHOLD"
  --trustee-ids "$TRUSTEE_IDS"
  --trustee-ips "$TRUSTEE_IPS"
  --public-host "$PUBLIC_HOST"
  --relay-port "$RELAY_PORT"
  --backend-base-url "$BACKEND_BASE_URL"
  --isego-source-ip "$ISEGO_SOURCE_IP"
)
$INSECURE && isego_args+=(--insecure-localhost)

"$SCRIPT_DIR/isego/start-dkg.sh" "${isego_args[@]}" &
ISEGO_PID=$!
ceremonies_track_pid "$ISEGO_PID"

# Wait for the relay to become available.
relay_scheme="wss"
$INSECURE && relay_scheme="ws"
relay_ws_url="${relay_scheme}://${PUBLIC_HOST}:${RELAY_PORT}"
log_info "Waiting for relay at ${relay_ws_url} ..."
for _ in $(seq 1 60); do
  if ! kill -0 "$ISEGO_PID" 2>/dev/null; then
    die "ISEGO side exited before the relay came up."
  fi
  if (cd "$WORKSPACE_ROOT/Ceremonies/Trustees" && RELAY_PORT="$RELAY_PORT" "$TRUSTEES_TSX" src/cli/relay-healthcheck.ts >/dev/null 2>&1); then
    log_info "Relay healthy."
    break
  fi
  sleep 1
done

# ---- Start external trustees ------------------------------------------------
IFS=',' read -r -a TID_ARR <<< "$TRUSTEE_IDS"
IFS=',' read -r -a TIP_ARR <<< "$TRUSTEE_IPS"
TRUSTEE_COUNT="${#TID_ARR[@]}"

EXTERNAL_PIDS=()
for idx in "${!TID_ARR[@]}"; do
  tid="${TID_ARR[$idx]}"
  tip="${TIP_ARR[$idx]}"
  [[ "$tid" == "isego" ]] && continue

  log_info "Spawning external trustee '$tid' (index $((idx + 1))) ..."
  args=(
    --config "$CEREMONY_CONFIG"
    --portal-election-id "$PORTAL_ELECTION_ID"
    --protocol-election-id "$PROTOCOL_ELECTION_ID"
    --ceremony-id "$CEREMONY_ID"
    --trustee-id "$tid"
    --trustee-index "$((idx + 1))"
    --threshold "$THRESHOLD"
    --trustee-count "$TRUSTEE_COUNT"
    --relay-url "$relay_ws_url"
    --data-dir "$WORKSPACE_ROOT/Ceremonies/Trustees/data/$tid"
  )
  $INSECURE && args+=(--insecure-localhost)
  if [[ "${RELAY_DEV_SKIP_IP_AUTH:-0}" != "1" ]]; then
    args+=(--source-ip "$tip")
  fi
  "$SCRIPT_DIR/external/join-dkg.sh" "${args[@]}" &
  EXTERNAL_PIDS+=("$!")
  ceremonies_track_pid "$!"
done

# ---- Wait for all participants ---------------------------------------------
EXIT_CODE=0
for pid in "${EXTERNAL_PIDS[@]}" "$ISEGO_PID"; do
  if ! wait "$pid"; then
    EXIT_CODE=1
  fi
done

if [[ "$EXIT_CODE" == 0 ]]; then
  print_box "DKG ceremony completed successfully" \
    "Election : $PORTAL_ELECTION_ID" \
    "Ceremony : $CEREMONY_ID" \
    "Result   : public artifact imported by the ISEGO trustee"
  log_info "DKG ceremony finished with status: success."
else
  print_box "DKG ceremony failed" \
    "Election : $PORTAL_ELECTION_ID" \
    "Ceremony : $CEREMONY_ID" \
    "Result   : at least one participant exited with errors"
  exit 1
fi

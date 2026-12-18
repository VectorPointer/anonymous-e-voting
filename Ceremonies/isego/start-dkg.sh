#!/usr/bin/env bash
# =============================================================================
# isego/start-dkg.sh
#
# ROLE: ISEGO operator.
# CEREMONY: Distributed Key Generation (DKG) — first ceremony per election.
#
# What this script does
# ---------------------
#   1. Reads INTERNAL_API_KEY from Backend/.env and fetches the protocol
#      election ID from the Backend API (so the ISEGO trustee can
#      auto-import the public artifact when the ceremony finishes).
#   2. Starts the DKG relay (Trustees/src/cli/relay.ts) bound to the public
#      host the operator chose.  The relay enforces per-trustee allowedIps.
#   3. Starts the local `isego` trustee (Trustees/src/cli/trustee.ts) and
#      points it at the relay over loopback.
#   4. Prints the exact `external/join-dkg.sh` invocations every external
#      trustee must run to participate.
#
# Why a single ISEGO script (and not one per role)
# ------------------------------------------------
#   The relay and the `isego` trustee live in the same ISEGO infrastructure
#   (same VM, same Kubernetes namespace, behind the same TLS terminator), so
#   the operator runs them together.  External trustees (`empresa`,
#   `auditoria`, …) live elsewhere and are intentionally split out into
#   external/join-dkg.sh.
#
# Security model
# --------------
#   * Trustees never accept inbound connections; they connect OUT to the
#     relay.  The relay binds to RELAY_LISTEN_HOST (default 0.0.0.0) and
#     authenticates each socket by source IP against `--trustee-ips`.
#   * In production the operator is expected to terminate TLS in front of
#     the relay (NGINX / Caddy / Cloud Run) and pass --public-host with the
#     wss:// hostname; --insecure-localhost is only for dev wrappers.
#   * INTERNAL_API_KEY is read from Backend/.env on the ISEGO host and
#     never printed nor passed to external trustees.
# =============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=../common/lib.sh
source "$SCRIPT_DIR/../common/lib.sh"

CONFIG_FILE=""
PORTAL_ELECTION_ID=""
CEREMONY_ID=""
THRESHOLD=""
TRUSTEE_IDS=""
TRUSTEE_IPS=""
PUBLIC_HOST=""
RELAY_PORT=""
BACKEND_BASE_URL_OVERRIDE=""
DATA_DIR_OVERRIDE=""
INSECURE=0
RELAY_DEV_SKIP_IP_AUTH=""
ISEGO_SOURCE_IP=""

usage() {
  cat <<'USAGE'
Usage: isego/start-dkg.sh --config <file> --portal-election-id <uuid> --backend-base-url <url> \
                           --public-host <host> --trustee-ips <empresa,auditoria,isego>

Required:
  --config <file>              Explicit P22.1 configuration file.
  --portal-election-id <uuid>   Portal election UUID.
  --backend-base-url <url>      Public Backend URL (no /api suffix).
  --public-host <host>          Hostname / IP that external trustees will use
                                to reach the DKG relay (e.g. wireguard IP
                                10.10.0.1 or relay.isego.example.com).
  --trustee-ips <csv>           Source IP each trustee will connect from
                                (one per --trustee-ids slot).  ISEGO is
                                always 127.0.0.1 because it runs in this
                                host.

Optional:
  --ceremony-id <id>            Ceremony id (if omitted, dkg-<portal-election-id> is used).
  --threshold <n>               Decryption threshold. If omitted, DKG_THRESHOLD is read from config.
  --trustee-ids <csv>           Ordered trustee ids. If omitted, DKG_TRUSTEE_IDS is read from config.
  --relay-port <n>              Relay TCP port. If omitted, DKG_RELAY_PORT is read from config.
                                 The relay binds to 0.0.0.0; restrict
                                 exposure with a firewall or reverse proxy.
  --data-dir <path>             Override TRUSTEE_DATA_DIR from config.
  --isego-source-ip <ip>        Source IP the local `isego` trustee uses.
                                If omitted, ISEGO_TRUSTEE_SOURCE_IP is read from config.
  --insecure-localhost          Allow http:// / ws:// (dev only).
  --help, -h                    Show this help.

Config keys used:
  BACKEND_BASE_URL, TRUSTEE_DATA_DIR, DKG_RELAY_PORT, DKG_THRESHOLD,
  DKG_TRUSTEE_IDS, ISEGO_TRUSTEE_SOURCE_IP, RELAY_DEV_SKIP_IP_AUTH,
  BACKEND_ENV_FILE.
USAGE
  exit "${1:-0}"
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --config) CONFIG_FILE="$2"; shift 2 ;;
    --portal-election-id) PORTAL_ELECTION_ID="$2"; shift 2 ;;
    --ceremony-id) CEREMONY_ID="$2"; shift 2 ;;
    --threshold) THRESHOLD="$2"; shift 2 ;;
    --trustee-ids) TRUSTEE_IDS="$2"; shift 2 ;;
    --trustee-ips) TRUSTEE_IPS="$2"; shift 2 ;;
    --public-host) PUBLIC_HOST="$2"; shift 2 ;;
    --relay-port) RELAY_PORT="$2"; shift 2 ;;
    --backend-base-url) BACKEND_BASE_URL_OVERRIDE="$2"; shift 2 ;;
    --data-dir) DATA_DIR_OVERRIDE="$2"; shift 2 ;;
    --isego-source-ip) ISEGO_SOURCE_IP="$2"; shift 2 ;;
    --insecure-localhost) INSECURE=1; export CEREMONIES_INSECURE=1; shift ;;
    --help|-h) usage 0 ;;
    *) usage 1 ;;
  esac
done

# ---- Validate inputs -------------------------------------------------------
[[ -n "$CONFIG_FILE" ]] || die "--config <file> is required. Run with --help."
load_isego_ceremony_config "$CONFIG_FILE"

if [[ -n "$BACKEND_BASE_URL_OVERRIDE" ]]; then BACKEND_BASE_URL="$BACKEND_BASE_URL_OVERRIDE"; fi
if [[ -n "$DATA_DIR_OVERRIDE" ]]; then DATA_DIR="$DATA_DIR_OVERRIDE"; else DATA_DIR="$TRUSTEE_DATA_DIR"; fi
if [[ -z "$THRESHOLD" && -n "${DKG_THRESHOLD:-}" ]]; then THRESHOLD="$DKG_THRESHOLD"; fi
if [[ -z "$TRUSTEE_IDS" && -n "${DKG_TRUSTEE_IDS:-}" ]]; then TRUSTEE_IDS="$DKG_TRUSTEE_IDS"; fi
if [[ -z "$RELAY_PORT" && -n "${DKG_RELAY_PORT:-}" ]]; then RELAY_PORT="$DKG_RELAY_PORT"; fi
if [[ -z "$ISEGO_SOURCE_IP" && -n "${ISEGO_TRUSTEE_SOURCE_IP:-}" ]]; then ISEGO_SOURCE_IP="$ISEGO_TRUSTEE_SOURCE_IP"; fi
require_base_tools
[[ -n "$PORTAL_ELECTION_ID" ]] || die "--portal-election-id is required"
require_uuid "--portal-election-id" "$PORTAL_ELECTION_ID"
[[ -n "$BACKEND_BASE_URL" ]] || die "--backend-base-url is required"
require_secure_http_url "--backend-base-url" "$BACKEND_BASE_URL"
[[ -n "$PUBLIC_HOST" ]] || die "--public-host is required"
[[ -n "$TRUSTEE_IPS" ]] || die "--trustee-ips is required"
[[ -n "$TRUSTEE_IDS" ]] || die "--trustee-ids is required or DKG_TRUSTEE_IDS must be set in config"
require_positive_int "--threshold" "$THRESHOLD"
require_positive_int "--relay-port" "$RELAY_PORT"
[[ -n "$ISEGO_SOURCE_IP" ]] || die "--isego-source-ip is required or ISEGO_TRUSTEE_SOURCE_IP must be set in config"
require_config_var RELAY_DEV_SKIP_IP_AUTH
require_config_var BACKEND_ENV_FILE
require_file "$BACKEND_ENV_FILE"
require_dir "$WORKSPACE_ROOT/Ceremonies/Trustees"
mkdir -p "$DATA_DIR"

CEREMONY_ID="${CEREMONY_ID:-dkg-${PORTAL_ELECTION_ID}}"

IFS=',' read -r -a TRUSTEE_ID_ARRAY <<< "$TRUSTEE_IDS"
IFS=',' read -r -a TRUSTEE_IP_ARRAY <<< "$TRUSTEE_IPS"
[[ "${#TRUSTEE_ID_ARRAY[@]}" -eq "${#TRUSTEE_IP_ARRAY[@]}" ]] \
  || die "--trustee-ids and --trustee-ips must have the same length"
[[ "$THRESHOLD" -le "${#TRUSTEE_ID_ARRAY[@]}" ]] \
  || die "--threshold ($THRESHOLD) cannot exceed trustee count (${#TRUSTEE_ID_ARRAY[@]})"

ISEGO_INDEX=""
for idx in "${!TRUSTEE_ID_ARRAY[@]}"; do
  if [[ "${TRUSTEE_ID_ARRAY[$idx]}" == "isego" ]]; then
    ISEGO_INDEX="$((idx + 1))"
    break
  fi
done
[[ -n "$ISEGO_INDEX" ]] || die "--trustee-ids must include 'isego'"
assert_tcp_port_free "DKG relay" "127.0.0.1" "$RELAY_PORT"
TRUSTEES_TSX="$(trustees_tsx)"

# ---- Read credentials and election metadata from local Backend env --------
INTERNAL_API_KEY="$(read_backend_internal_api_key "$BACKEND_ENV_FILE")"
log_info "Fetching protocol election ID from Backend..."
PROTOCOL_ELECTION_ID="$(fetch_protocol_election_id "$BACKEND_BASE_URL" "$PORTAL_ELECTION_ID")"
log_info "Protocol election ID: $PROTOCOL_ELECTION_ID"

# ---- Decide URLs the external trustees will see ---------------------------
SCHEME_WS="wss"
SCHEME_HTTP="https"
if (( INSECURE == 1 )); then SCHEME_WS="ws"; SCHEME_HTTP="http"; fi
EXTERNAL_RELAY_URL="${SCHEME_WS}://${PUBLIC_HOST}:${RELAY_PORT}"
LOCAL_RELAY_SCHEME="ws"
if [[ -n "${RELAY_TLS_CERT_FILE:-}" && -n "${RELAY_TLS_KEY_FILE:-}" ]]; then
  LOCAL_RELAY_SCHEME="wss"
fi
LOCAL_RELAY_URL="${LOCAL_RELAY_SCHEME}://127.0.0.1:${RELAY_PORT}"

log_info "Election:           $PORTAL_ELECTION_ID"
log_info "Ceremony:           $CEREMONY_ID"
log_info "Threshold:          ${THRESHOLD}-of-${#TRUSTEE_ID_ARRAY[@]}"
log_info "Trustees:           $TRUSTEE_IDS"
log_info "Allowed IPs:        $TRUSTEE_IPS"
log_info "Public relay URL:   $EXTERNAL_RELAY_URL"
log_info "Backend URL:        $BACKEND_BASE_URL"

# ---- Launch relay ----------------------------------------------------------
ceremonies_install_cleanup_trap

log_info "Starting DKG relay on 0.0.0.0:${RELAY_PORT} ..."
pushd "$WORKSPACE_ROOT/Ceremonies/Trustees" >/dev/null
RELAY_PORT="$RELAY_PORT" \
CEREMONY_ID="$CEREMONY_ID" \
PROTOCOL_ELECTION_ID="$PROTOCOL_ELECTION_ID" \
THRESHOLD="$THRESHOLD" \
TRUSTEE_IDS="$TRUSTEE_IDS" \
TRUSTEE_IPS="$TRUSTEE_IPS" \
RELAY_DEV_SKIP_IP_AUTH="$RELAY_DEV_SKIP_IP_AUTH" \
DATA_DIR="$DATA_DIR/relay" \
  "$TRUSTEES_TSX" src/cli/relay.ts &
RELAY_PID=$!
popd >/dev/null
ceremonies_track_pid "$RELAY_PID"

# Wait for the relay to become reachable.
relay_ready=0
for _ in $(seq 1 30); do
  if ! kill -0 "$RELAY_PID" 2>/dev/null; then
    die "DKG relay exited before becoming ready"
  fi
  if (cd "$WORKSPACE_ROOT/Ceremonies/Trustees" && RELAY_PORT="$RELAY_PORT" "$TRUSTEES_TSX" src/cli/relay-healthcheck.ts >/dev/null 2>&1); then
    relay_ready=1
    break
  fi
  sleep 1
done
[[ "$relay_ready" -eq 1 ]] || die "DKG relay did not become ready on port $RELAY_PORT"
log_info "Relay healthy."

# ---- Print join commands for external trustees ----------------------------
external_config_for() {
  case "$1" in
    empresa) printf './external/company.env' ;;
    auditor|auditoria|auditora) printf './external/auditor.env' ;;
    *) printf './external/%s.env' "$1" ;;
  esac
}

join_lines=()
for idx in "${!TRUSTEE_ID_ARRAY[@]}"; do
  tid="${TRUSTEE_ID_ARRAY[$idx]}"
  [[ "$tid" == "isego" ]] && continue
  config_hint="$(external_config_for "$tid")"
  join_lines+=(
    "  ./Ceremonies/external/join-dkg.sh \\"
    "    --config ${config_hint} \\"
    "    --portal-election-id ${PORTAL_ELECTION_ID} \\"
    "    --protocol-election-id ${PROTOCOL_ELECTION_ID} \\"
    "    --ceremony-id ${CEREMONY_ID} \\"
    "    --trustee-id ${tid} \\"
    "    --trustee-index $((idx + 1)) \\"
    "    --threshold ${THRESHOLD} \\"
    "    --trustee-count ${#TRUSTEE_ID_ARRAY[@]} \\"
    "    --relay-url ${EXTERNAL_RELAY_URL}"
    ""
  )
done

print_box "External trustees: run the command for your role" "${join_lines[@]}"

# ---- Launch the ISEGO trustee ---------------------------------------------
log_info "Starting local trustee 'isego' (index $ISEGO_INDEX) ..."
pushd "$WORKSPACE_ROOT/Ceremonies/Trustees" >/dev/null
RELAY_URL="$LOCAL_RELAY_URL" \
CEREMONY_ID="$CEREMONY_ID" \
PROTOCOL_ELECTION_ID="$PROTOCOL_ELECTION_ID" \
TRUSTEE_ID="isego" \
TRUSTEE_INDEX="$ISEGO_INDEX" \
THRESHOLD="$THRESHOLD" \
TRUSTEE_COUNT="${#TRUSTEE_ID_ARRAY[@]}" \
TRUSTEE_SOURCE_IP="$ISEGO_SOURCE_IP" \
DATA_DIR="$DATA_DIR/isego" \
BACKEND_BASE_URL="$BACKEND_BASE_URL" \
INTERNAL_API_KEY="$INTERNAL_API_KEY" \
PORTAL_ELECTION_ID="$PORTAL_ELECTION_ID" \
BACKEND_IMPORT_TRUSTEE_ID="isego" \
  "$TRUSTEES_TSX" src/cli/trustee.ts &
ISEGO_PID=$!
popd >/dev/null
ceremonies_track_pid "$ISEGO_PID"

# ISEGO trustee terminates when the ceremony finishes.  The relay is a
# long-lived process and is killed by ceremonies_cleanup on exit.
if ! wait "$ISEGO_PID"; then
  die "Local trustee 'isego' exited with non-zero status. See logs above."
fi

log_info "DKG ceremony finished. Public artifact imported to backend."

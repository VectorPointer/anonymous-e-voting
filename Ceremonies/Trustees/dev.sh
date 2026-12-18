#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

PRESERVED_CEREMONY_ID="${CEREMONY_ID-}"
PRESERVED_PROTOCOL_ELECTION_ID="${PROTOCOL_ELECTION_ID-}"
PRESERVED_THRESHOLD="${THRESHOLD-}"
PRESERVED_RELAY_PORT="${RELAY_PORT-}"
PRESERVED_TRUSTEE_IDS="${TRUSTEE_IDS-}"
PRESERVED_TRUSTEE_IPS="${TRUSTEE_IPS-}"
PRESERVED_BACKEND_BASE_URL="${BACKEND_BASE_URL-}"
PRESERVED_INTERNAL_API_KEY="${INTERNAL_API_KEY-}"
PRESERVED_PORTAL_ELECTION_ID="${PORTAL_ELECTION_ID-}"
PRESERVED_BACKEND_IMPORT_TRUSTEE_ID="${BACKEND_IMPORT_TRUSTEE_ID-}"
PRESERVED_BACKEND_IMPORT_TIMEOUT_MS="${BACKEND_IMPORT_TIMEOUT_MS-}"
PRESERVED_BACKEND_IMPORT_RETRIES="${BACKEND_IMPORT_RETRIES-}"
PRESERVED_BACKEND_IMPORT_RETRY_DELAY_MS="${BACKEND_IMPORT_RETRY_DELAY_MS-}"

source .env 2>/dev/null || true

[ -n "$PRESERVED_CEREMONY_ID" ] && export CEREMONY_ID="$PRESERVED_CEREMONY_ID"
[ -n "$PRESERVED_PROTOCOL_ELECTION_ID" ] && export PROTOCOL_ELECTION_ID="$PRESERVED_PROTOCOL_ELECTION_ID"
[ -n "$PRESERVED_THRESHOLD" ] && export THRESHOLD="$PRESERVED_THRESHOLD"
[ -n "$PRESERVED_RELAY_PORT" ] && export RELAY_PORT="$PRESERVED_RELAY_PORT"
[ -n "$PRESERVED_TRUSTEE_IDS" ] && export TRUSTEE_IDS="$PRESERVED_TRUSTEE_IDS"
[ -n "$PRESERVED_TRUSTEE_IPS" ] && export TRUSTEE_IPS="$PRESERVED_TRUSTEE_IPS"
[ -n "$PRESERVED_BACKEND_BASE_URL" ] && export BACKEND_BASE_URL="$PRESERVED_BACKEND_BASE_URL"
[ -n "$PRESERVED_INTERNAL_API_KEY" ] && export INTERNAL_API_KEY="$PRESERVED_INTERNAL_API_KEY"
[ -n "$PRESERVED_PORTAL_ELECTION_ID" ] && export PORTAL_ELECTION_ID="$PRESERVED_PORTAL_ELECTION_ID"
[ -n "$PRESERVED_BACKEND_IMPORT_TRUSTEE_ID" ] && export BACKEND_IMPORT_TRUSTEE_ID="$PRESERVED_BACKEND_IMPORT_TRUSTEE_ID"
[ -n "$PRESERVED_BACKEND_IMPORT_TIMEOUT_MS" ] && export BACKEND_IMPORT_TIMEOUT_MS="$PRESERVED_BACKEND_IMPORT_TIMEOUT_MS"
[ -n "$PRESERVED_BACKEND_IMPORT_RETRIES" ] && export BACKEND_IMPORT_RETRIES="$PRESERVED_BACKEND_IMPORT_RETRIES"
[ -n "$PRESERVED_BACKEND_IMPORT_RETRY_DELAY_MS" ] && export BACKEND_IMPORT_RETRY_DELAY_MS="$PRESERVED_BACKEND_IMPORT_RETRY_DELAY_MS"

export CEREMONY_ID="${CEREMONY_ID:-dkg-dev-$(date +%s)}"
export PROTOCOL_ELECTION_ID="${PROTOCOL_ELECTION_ID:-0x0000000000000000000000000000000000000000000000000000000000000001}"
export THRESHOLD="${THRESHOLD:-2}"
export RELAY_PORT="${RELAY_PORT:-8080}"
export RELAY_URL="ws://localhost:${RELAY_PORT}"
export TRUSTEE_IDS="${TRUSTEE_IDS:-empresa,auditoria,isego}"
export TRUSTEE_IPS="${TRUSTEE_IPS:-127.0.0.11,127.0.0.12,127.0.0.13}"

# On Linux only 127.0.0.1 is bound by default; fallback to it for all trustees
# when the loopback aliases are unavailable (avoids EINVAL on localAddress bind).
# On macOS the full 127/8 block is available so no fallback is needed.
resolve_trustee_ips() {
  local first_ip
  IFS=',' read -r first_ip _ <<< "$TRUSTEE_IPS"
  if node --input-type=module -e "
    import net from 'node:net';
    const s = net.createConnection({ host: 'localhost', port: 65535, localAddress: '${first_ip}' });
    s.once('connect', () => { s.destroy(); process.exit(0); });
    s.once('error', (e) => process.exit(e.code === 'ECONNREFUSED' ? 0 : 1));
    setTimeout(() => { s.destroy(); process.exit(1); }, 500);
  " 2>/dev/null; then
    return
  fi
  # Aliases unavailable; collapse all IPs to 127.0.0.1.
  local count fallback_ips=""
  IFS=',' read -r -a _tmp_arr <<< "$TRUSTEE_IPS"
  count="${#_tmp_arr[@]}"
  for _ in $(seq 1 "$count"); do
    fallback_ips="${fallback_ips:+${fallback_ips},}127.0.0.1"
  done
  echo "[dev] Loopback aliases unavailable; IP auth disabled for dev mode"
  export RELAY_DEV_SKIP_IP_AUTH=1
  export TRUSTEE_IPS="$fallback_ips"
}
resolve_trustee_ips

export BACKEND_BASE_URL="${BACKEND_BASE_URL:-}"
export INTERNAL_API_KEY="${INTERNAL_API_KEY:-}"
export PORTAL_ELECTION_ID="${PORTAL_ELECTION_ID:-}"
export BACKEND_IMPORT_TIMEOUT_MS="${BACKEND_IMPORT_TIMEOUT_MS:-10000}"
export BACKEND_IMPORT_RETRIES="${BACKEND_IMPORT_RETRIES:-5}"
export BACKEND_IMPORT_RETRY_DELAY_MS="${BACKEND_IMPORT_RETRY_DELAY_MS:-2000}"

IFS=',' read -r -a TRUSTEE_ID_ARRAY <<< "$TRUSTEE_IDS"
IFS=',' read -r -a TRUSTEE_IP_ARRAY <<< "$TRUSTEE_IPS"

if [ "${#TRUSTEE_ID_ARRAY[@]}" -eq 0 ]; then
  echo "TRUSTEE_IDS must contain at least one trustee"
  exit 1
fi

if [ "${#TRUSTEE_ID_ARRAY[@]}" -ne "${#TRUSTEE_IP_ARRAY[@]}" ]; then
  echo "TRUSTEE_IDS and TRUSTEE_IPS must contain the same number of entries"
  exit 1
fi

export TRUSTEE_COUNT="${#TRUSTEE_ID_ARRAY[@]}"

if ! [[ "$THRESHOLD" =~ ^[0-9]+$ ]] || [ "$THRESHOLD" -lt 1 ] || [ "$THRESHOLD" -gt "$TRUSTEE_COUNT" ]; then
  echo "THRESHOLD must be an integer between 1 and TRUSTEE_COUNT"
  exit 1
fi

DEFAULT_BACKEND_IMPORT_TRUSTEE_ID="${TRUSTEE_ID_ARRAY[0]}"
for trustee_id in "${TRUSTEE_ID_ARRAY[@]}"; do
  if [ "$trustee_id" = "isego" ]; then
    DEFAULT_BACKEND_IMPORT_TRUSTEE_ID="isego"
    break
  fi
done

export BACKEND_IMPORT_TRUSTEE_ID="${BACKEND_IMPORT_TRUSTEE_ID:-$DEFAULT_BACKEND_IMPORT_TRUSTEE_ID}"

if [ -n "$BACKEND_BASE_URL" ] || [ -n "$INTERNAL_API_KEY" ] || [ -n "$PORTAL_ELECTION_ID" ]; then
  if [ -z "$BACKEND_BASE_URL" ] || [ -z "$INTERNAL_API_KEY" ] || [ -z "$PORTAL_ELECTION_ID" ]; then
    echo "Configure BACKEND_BASE_URL, INTERNAL_API_KEY and PORTAL_ELECTION_ID together"
    exit 1
  fi

  trustee_found=0
  for trustee_id in "${TRUSTEE_ID_ARRAY[@]}"; do
    if [ "$trustee_id" = "$BACKEND_IMPORT_TRUSTEE_ID" ]; then
      trustee_found=1
      break
    fi
  done

  if [ "$trustee_found" -ne 1 ]; then
    echo "BACKEND_IMPORT_TRUSTEE_ID must be one of TRUSTEE_IDS"
    exit 1
  fi
fi

echo "=== DKG Development Ceremony ==="
echo "  Ceremony:  ${CEREMONY_ID}"
echo "  Protocol:  ${PROTOCOL_ELECTION_ID}"
echo "  Config:   ${THRESHOLD}-of-${TRUSTEE_COUNT}"
echo "  Trustees: ${TRUSTEE_IDS}"
if [ -n "$BACKEND_BASE_URL" ]; then
  echo "  Backend:  ${BACKEND_BASE_URL} (publisher: ${BACKEND_IMPORT_TRUSTEE_ID})"
fi
echo ""

cleanup() {
  echo "Stopping all processes..."
  kill $(jobs -p) 2>/dev/null || true
  wait 2>/dev/null || true
}
trap cleanup EXIT

echo "[dev] Starting relay server on port ${RELAY_PORT}..."
DATA_DIR="./data/relay" \
TRUSTEE_IDS="$TRUSTEE_IDS" \
TRUSTEE_IPS="$TRUSTEE_IPS" \
npx tsx src/cli/relay.ts &

relay_pid=$!

relay_ready=0
for _attempt in $(seq 1 20); do
  if RELAY_PORT="$RELAY_PORT" npx tsx src/cli/relay-healthcheck.ts; then
    relay_ready=1
    break
  fi

  if ! kill -0 "$relay_pid" 2>/dev/null; then
    echo "[dev] Relay process exited before becoming ready"
    wait "$relay_pid"
    exit 1
  fi

  sleep 1
done

if [ "$relay_ready" -ne 1 ]; then
  echo "[dev] Relay did not become ready on port ${RELAY_PORT}"
  exit 1
fi

trustee_pids=()
for index in "${!TRUSTEE_ID_ARRAY[@]}"; do
  trustee_id="${TRUSTEE_ID_ARRAY[$index]}"
  trustee_ip="${TRUSTEE_IP_ARRAY[$index]}"
  trustee_index="$((index + 1))"

  echo "[dev] Starting ${trustee_id}..."
  export TRUSTEE_ID="$trustee_id"
  export TRUSTEE_INDEX="$trustee_index"
  export DATA_DIR="./data/${trustee_id}"
  if [ "${RELAY_DEV_SKIP_IP_AUTH:-0}" = "1" ]; then
    unset TRUSTEE_SOURCE_IP
  else
    export TRUSTEE_SOURCE_IP="$trustee_ip"
  fi
  npx tsx src/cli/trustee.ts &
  trustee_pids+=("$!")
done

# Wait only for trustees: the relay is a support service that does not
# exit on its own, so the cleanup trap will kill it on exit.
for pid in "${trustee_pids[@]}"; do
  wait "$pid"
done

echo ""
echo "=== All trustees finished ==="

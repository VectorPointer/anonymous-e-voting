#!/usr/bin/env bash
# =============================================================================
# Ceremonies — shared helper library
#
# Single source of truth for logging, validation, secure URL handling and
# Backend / TrusteeRouter HTTP I/O used by the DKG and Tally orchestration
# scripts.  Role-specific scripts (isego/*.sh, external/*.sh, dev wrappers)
# source this file; they must not duplicate any of the functions defined here.
# =============================================================================
set -euo pipefail

CEREMONIES_LIB_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CEREMONIES_DIR="$(cd "$CEREMONIES_LIB_DIR/.." && pwd)"
WORKSPACE_ROOT="$(cd "$CEREMONIES_DIR/.." && pwd)"
export CEREMONIES_LIB_DIR CEREMONIES_DIR WORKSPACE_ROOT

# shellcheck source=config.sh
source "$CEREMONIES_LIB_DIR/config.sh"

# ── Logging ───────────────────────────────────────────────────────────────────
log_info()  { echo "[INFO]  $(date +%H:%M:%S) $*"; }
log_warn()  { echo "[WARN]  $(date +%H:%M:%S) $*" >&2; }
log_error() { echo "[ERROR] $(date +%H:%M:%S) $*" >&2; }
die()       { log_error "$@"; exit 1; }

# ── Tool prerequisites ────────────────────────────────────────────────────────
_install_hint() {
  case "$1" in
    curl)  echo "sudo apt install -y curl" ;;
    jq)    echo "sudo apt install -y jq" ;;
    node)  echo "Install Node.js (v20+ LTS): https://nodejs.org" ;;
    npm)   echo "npm comes bundled with Node.js: https://nodejs.org" ;;
    *)     echo "Install '$1' using your system package manager." ;;
  esac
}

require_command() {
  local cmd="$1"
  command -v "$cmd" >/dev/null 2>&1 && return 0
  die "Required tool not found: $cmd
       → $(_install_hint "$cmd")"
}

require_file() { [[ -f "$1" ]] || die "Required file not found: $1"; }
require_dir()  { [[ -d "$1" ]] || die "Required directory not found: $1"; }

require_node_version() {
  local min_major="$1"
  require_command node
  local actual_major
  actual_major="$(node --version 2>/dev/null | sed 's/v//' | cut -d. -f1)"
  [[ "$actual_major" -ge "$min_major" ]] 2>/dev/null \
    || die "Node.js v${min_major}+ is required (found: $(node --version 2>/dev/null || echo unknown)).
       → Download the latest LTS: https://nodejs.org"
}

require_base_tools() {
  require_command curl
  require_command jq
  require_node_version 20
  require_command npm
}

# ── Input validation ──────────────────────────────────────────────────────────
is_uuid()        { [[ "$1" =~ ^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$ ]]; }
is_hex32()       { [[ "$1" =~ ^0x[0-9a-fA-F]{64}$ ]]; }
is_positive_int(){ [[ "$1" =~ ^[0-9]+$ ]] && [[ "$1" -ge 1 ]]; }

require_uuid() {
  local label="$1" value="$2"
  is_uuid "$value" || die "$label must be a UUID (got: $value)"
}

require_positive_int() {
  local label="$1" value="$2"
  is_positive_int "$value" || die "$label must be a positive integer (got: $value)"
}

# ── Secure URL enforcement ────────────────────────────────────────────────────
# Ceremonies run over TLS.  Plain http:// or ws:// is only allowed when the
# operator explicitly passes --insecure-localhost (dev/testing only).
ceremonies_insecure_allowed() {
  case "${CEREMONIES_INSECURE:-0}" in 1|true|TRUE|yes|YES) return 0 ;; *) return 1 ;; esac
}

require_secure_http_url() {
  local label="$1" url="$2"
  [[ "$url" =~ ^https:// ]] && return 0
  if [[ "$url" =~ ^http:// ]]; then
    ceremonies_insecure_allowed \
      || die "$label must be an https:// URL (got: $url).  Pass --insecure-localhost only for local dev."
    return 0
  fi
  die "$label must be an http(s):// URL (got: $url)"
}

require_secure_ws_url() {
  local label="$1" url="$2"
  [[ "$url" =~ ^wss:// ]] && return 0
  if [[ "$url" =~ ^ws:// ]]; then
    ceremonies_insecure_allowed \
      || die "$label must be a wss:// URL (got: $url).  Pass --insecure-localhost only for local dev."
    return 0
  fi
  die "$label must be a ws(s):// URL (got: $url)"
}

require_rpc_url() {
  local label="$1" url="$2"
  [[ "$url" =~ ^https?:// ]] || die "$label must be an http(s):// RPC URL (got: $url)"
}

# ── Port availability check ───────────────────────────────────────────────────
assert_tcp_port_free() {
  local label="$1" host="$2" port="$3"
  set +e
  PORT_CHECK_HOST="$host" PORT_CHECK_PORT="$port" node --input-type=module -e "
    import net from 'node:net';
    const host = process.env.PORT_CHECK_HOST;
    const port = Number(process.env.PORT_CHECK_PORT);
    const socket = net.createConnection({ host, port });
    const timer = setTimeout(() => { socket.destroy(); process.exit(0); }, 500);
    socket.once('connect', () => { clearTimeout(timer); socket.end(); process.exit(2); });
    socket.once('error', (e) => { clearTimeout(timer); process.exit(e?.code === 'ECONNREFUSED' ? 0 : 1); });
  " >/dev/null 2>&1
  local status="$?"
  set -e
  case "$status" in
    0) return 0 ;;
    2) die "$label: port $port is already in use on $host.  Stop the existing process or choose another port." ;;
    *) die "$label: could not verify whether port $port is free on $host." ;;
  esac
}

# ── Node.js dependencies ──────────────────────────────────────────────────────
_find_tsx() {
  local workspace_local="$1"
  if [[ -f "$workspace_local/node_modules/.bin/tsx" ]]; then
    printf '%s' "$workspace_local/node_modules/.bin/tsx"
  elif [[ -f "$WORKSPACE_ROOT/node_modules/.bin/tsx" ]]; then
    printf '%s' "$WORKSPACE_ROOT/node_modules/.bin/tsx"
  else
    die "Node.js dependencies are not installed.
       → Run: npm install  (from $WORKSPACE_ROOT)"
  fi
}

trustees_tsx() {
  _find_tsx "$WORKSPACE_ROOT/Ceremonies/Trustees"
}

router_tsx() {
  _find_tsx "$WORKSPACE_ROOT/Ceremonies/TrusteeRouter"
}

# ── Env file readers ──────────────────────────────────────────────────────────
read_env_value() {
  local env_file="$1" key="$2"
  require_file "$env_file"
  grep -E "^${key}=" "$env_file" | head -n 1 | cut -d= -f2- | sed 's/^"\(.*\)"$/\1/'
}

read_backend_internal_api_key() {
  local backend_env="${1:-$WORKSPACE_ROOT/Backend/.env}"
  local value
  value="$(read_env_value "$backend_env" INTERNAL_API_KEY || true)"
  [[ -n "$value" ]] || die "INTERNAL_API_KEY not found in $backend_env"
  printf '%s' "$value"
}

fetch_protocol_election_id() {
  local backend_url="$1" portal_election_id="$2"
  local response protocol_election_id
  if ! response="$(http_get "Backend election lookup" "${backend_url}/api/elections/${portal_election_id}")"; then
    die "Backend election lookup failed for portal election $portal_election_id"
  fi
  protocol_election_id="$(printf '%s' "$response" | jq -r '.protocolElectionId // empty')"
  if [[ -z "$protocol_election_id" ]]; then
    protocol_election_id="$(WORKSPACE_ROOT="$WORKSPACE_ROOT" PORTAL_ELECTION_ID="$portal_election_id" node --input-type=module -e "
      import path from 'node:path';
      import { pathToFileURL } from 'node:url';
      const moduleUrl = pathToFileURL(path.join(process.env.WORKSPACE_ROOT, 'Shared/crypto/hex.js')).href;
      const { deriveProtocolElectionId } = await import(moduleUrl);
      console.log(deriveProtocolElectionId(process.env.PORTAL_ELECTION_ID));
    ")"
  fi
  [[ "$protocol_election_id" =~ ^0x[0-9a-fA-F]{64}$ ]] \
    || die "protocolElectionId has unexpected format: $protocol_election_id"
  printf '%s' "$protocol_election_id"
}

read_router_admin_api_key() {
  local router_env="${1:-$WORKSPACE_ROOT/Ceremonies/TrusteeRouter/.env}"
  local value
  value="$(read_env_value "$router_env" ROUTER_ADMIN_API_KEY || true)"
  [[ -n "$value" ]] || die "ROUTER_ADMIN_API_KEY not found in $router_env"
  printf '%s' "$value"
}

# ── HTTP helpers ──────────────────────────────────────────────────────────────
# Always check HTTP status and print the response body on error so the operator
# never has to debug a silent curl failure.
http_get() {
  local label="$1" url="$2"
  local body status
  body="$(mktemp)"
  status="$(curl -sS -o "$body" -w '%{http_code}' "$url")" \
    || { rm -f "$body"; die "$label: GET $url failed (network error)"; }
  if [[ "$status" != "200" ]]; then
    log_error "$label: GET $url returned HTTP $status"
    cat "$body" >&2 || true
    rm -f "$body"
    exit 1
  fi
  cat "$body"
  rm -f "$body"
}

http_get_authed() {
  local label="$1" url="$2" api_key="$3"
  local body status
  body="$(mktemp)"
  status="$(curl -sS -o "$body" -w '%{http_code}' \
    -H "Authorization: Bearer ${api_key}" \
    -H "X-Caller-Service: devops" \
    "$url")" \
    || { rm -f "$body"; die "$label: GET $url failed (network error)"; }
  if [[ "$status" != "200" ]]; then
    log_error "$label: GET $url returned HTTP $status"
    cat "$body" >&2 || true
    rm -f "$body"
    exit 1
  fi
  cat "$body"
  rm -f "$body"
}

http_post_json() {
  local label="$1" url="$2" payload="$3" expected_status="${4:-201}"
  shift 4 || true
  local extra_headers=("$@")
  local body status args=()
  body="$(mktemp)"
  args=(-sS -o "$body" -w '%{http_code}' -X POST "$url" -H 'Content-Type: application/json')
  for h in "${extra_headers[@]}"; do args+=(-H "$h"); done
  args+=(-d "$payload")
  status="$(curl "${args[@]}")" \
    || { rm -f "$body"; die "$label: POST $url failed (network error)"; }
  if [[ "$status" != "$expected_status" ]]; then
    log_error "$label: POST $url returned HTTP $status (expected $expected_status)"
    cat "$body" >&2 || true
    rm -f "$body"
    exit 1
  fi
  cat "$body"
  rm -f "$body"
}

# ── Backend helpers ───────────────────────────────────────────────────────────
backend_get_election() {
  http_get "Backend election lookup" "${1}/api/elections/${2}"
}

backend_get_election_state() {
  local api_key="${3:-${INTERNAL_API_KEY:-}}"
  [[ -n "$api_key" ]] || die "INTERNAL_API_KEY is required to read election state"
  http_get_authed "Backend election state" "${1}/internal/v1/elections/${2}/state" "$api_key"
}

# ── Process management ────────────────────────────────────────────────────────
ceremonies_pids=()
ceremonies_signalled=0

ceremonies_track_pid() { ceremonies_pids+=("$1"); }

ceremonies_signal_children() {
  local pid
  for pid in "${ceremonies_pids[@]:-}"; do
    [[ -n "${pid:-}" ]] || continue
    kill "$pid" 2>/dev/null || true
  done
}

ceremonies_on_signal() {
  ceremonies_signalled=1
  ceremonies_signal_children
}

ceremonies_on_exit() {
  ceremonies_signal_children
  wait 2>/dev/null || true
}

ceremonies_install_cleanup_trap() {
  trap ceremonies_on_exit EXIT
  trap 'ceremonies_on_signal; exit 130' INT
  trap 'ceremonies_on_signal; exit 143' TERM
}

# ── Display helper ─────────────────────────────────────────────────────────────
print_box() {
  local title="$1"; shift
  echo
  echo "============================================================================"
  printf '  %s\n' "$title"
  echo "----------------------------------------------------------------------------"
  for line in "$@"; do printf '  %s\n' "$line"; done
  echo "============================================================================"
  echo
}

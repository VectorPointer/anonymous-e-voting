#!/usr/bin/env bash
# End-to-end smoke test for the ISEGO voting stack.
#
# Starts the docker stack with `npm run docker:start`, waits for all containers
# to be healthy, runs HTTP checks against every service, then stops the stack.
#
# Usage:
#   bash scripts/smoke-test.sh              # full run: start → check → stop
#   bash scripts/smoke-test.sh --no-start  # skip docker:start (already running)
#   bash scripts/smoke-test.sh --no-stop   # leave stack running after checks
#   bash scripts/smoke-test.sh --no-start --no-stop  # check only
#   bash scripts/smoke-test.sh --lan-ip 192.168.1.x  # test LAN IP instead of localhost

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

# ── CLI flags ──────────────────────────────────────────────────────────────────

DO_START=true
DO_STOP=true
LAN_IP="localhost"

for arg in "$@"; do
  case "$arg" in
    --no-start)  DO_START=false ;;
    --no-stop)   DO_STOP=false ;;
    --lan-ip)    ;;  # handled by next token
    *)
      if [[ "${PREV_ARG:-}" == "--lan-ip" ]]; then LAN_IP="$arg"; fi
      ;;
  esac
  PREV_ARG="$arg"
done

# Re-parse --lan-ip <value> properly
for i in "$@"; do
  if [[ "$i" == "--lan-ip" ]]; then
    shift_next=true
  elif [[ "${shift_next:-false}" == "true" ]]; then
    LAN_IP="$i"
    shift_next=false
  fi
done

# ── Output helpers ─────────────────────────────────────────────────────────────

BOLD='\033[1m'; RED='\033[0;31m'; GREEN='\033[0;32m'
YELLOW='\033[0;33m'; CYAN='\033[0;36m'; RESET='\033[0m'

PASS_COUNT=0
FAIL_COUNT=0

info()  { echo -e "${CYAN}[INFO]${RESET} $*"; }
ok()    { echo -e "${GREEN}[PASS]${RESET} $*"; PASS_COUNT=$(( PASS_COUNT + 1 )); }
fail()  { echo -e "${RED}[FAIL]${RESET} $*"; FAIL_COUNT=$(( FAIL_COUNT + 1 )); }
warn()  { echo -e "${YELLOW}[WARN]${RESET} $*"; }
header(){ echo -e "\n${BOLD}── $* ──${RESET}"; }

# ── HTTP check helpers ─────────────────────────────────────────────────────────

# check_http <label> <url> [expected_status] [extra_curl_args...]
# Passes if HTTP status equals expected_status (default: 200).
check_http() {
  local label="$1" url="$2" expected="${3:-200}"
  shift 3 || true
  local status
  status=$(curl -sk -o /dev/null -w '%{http_code}' --max-time 5 "$@" "$url" 2>/dev/null; echo "")
  status="${status//[[:space:]]/}"
  [[ -z "$status" ]] && status="000"
  if [[ "$status" == "$expected" ]]; then
    ok "$label → HTTP $status"
  else
    fail "$label → expected HTTP $expected, got $status (url: $url)"
  fi
}

# check_json <label> <url> <jq_filter> <expected_value>
# Passes if the JSON response field matches the expected value.
check_json() {
  local label="$1" url="$2" filter="$3" expected="$4"
  local body
  body=$(curl -sk --max-time 5 "$url" 2>/dev/null || echo "")
  local actual
  actual=$(echo "$body" | jq -r "$filter" 2>/dev/null || echo "<parse error>")
  if [[ "$actual" == "$expected" ]]; then
    ok "$label → $filter = \"$expected\""
  else
    fail "$label → $filter expected \"$expected\", got \"$actual\""
  fi
}

# check_not_5xx <label> <url> [extra_curl_args...]
# Passes if HTTP status is not a 5xx error (service is reachable even if 4xx).
check_not_5xx() {
  local label="$1" url="$2"
  shift 2
  local status
  status=$(curl -sk -o /dev/null -w '%{http_code}' --max-time 5 "$@" "$url" 2>/dev/null; echo "")
  status="${status//[[:space:]]/}"
  [[ -z "$status" ]] && status="000"
  if [[ "${status:0:1}" != "5" && "$status" != "000" ]]; then
    ok "$label → HTTP $status (non-5xx)"
  else
    fail "$label → HTTP $status (5xx or unreachable)"
  fi
}

# ── Docker helpers ─────────────────────────────────────────────────────────────

wait_healthy() {
  local container="$1" timeout="${2:-90}"
  info "Waiting for $container to become healthy (up to ${timeout}s)..."
  local elapsed=0
  while (( elapsed < timeout )); do
    local health
    health=$(docker inspect --format='{{.State.Health.Status}}' "$container" 2>/dev/null || echo "missing")
    case "$health" in
      healthy) return 0 ;;
      unhealthy) warn "$container is unhealthy"; return 1 ;;
    esac
    sleep 3; (( elapsed += 3 ))
  done
  warn "$container did not become healthy within ${timeout}s"
  return 1
}

wait_running() {
  local container="$1" timeout="${2:-60}"
  local elapsed=0
  while (( elapsed < timeout )); do
    local state
    state=$(docker inspect --format='{{.State.Status}}' "$container" 2>/dev/null || echo "missing")
    [[ "$state" == "running" ]] && return 0
    sleep 3; (( elapsed += 3 ))
  done
  return 1
}

container_running() {
  local state
  state=$(docker inspect --format='{{.State.Status}}' "$1" 2>/dev/null || echo "missing")
  [[ "$state" == "running" ]]
}

# ── 1. Prerequisites ───────────────────────────────────────────────────────────

header "Prerequisites"

if ! command -v docker &>/dev/null; then
  fail "docker not found in PATH"; exit 1
fi
if ! command -v npm &>/dev/null; then
  fail "npm not found in PATH"; exit 1
fi
if ! command -v jq &>/dev/null; then
  fail "jq not found (required for JSON checks)"; exit 1
fi
if ! command -v curl &>/dev/null; then
  fail "curl not found in PATH"; exit 1
fi
ok "docker, npm, jq, curl found"

if ! docker info &>/dev/null; then
  fail "Docker daemon is not running"; exit 1
fi
ok "Docker daemon is running"

TLS_DIR="$(cd "$ROOT" && node -e "
  const fs = require('fs'), path = require('path')
  const env = fs.readFileSync('docker/.env', 'utf8')
  const m = env.match(/^DEPLOY_TLS_DIR=(.+)/m)
  const rel = m ? m[1].trim() : '../.cache/dev-https'
  console.log(path.resolve('docker', rel))
" 2>/dev/null || echo "$ROOT/.cache/dev-https")"

if [[ ! -f "$TLS_DIR/server.crt" ]]; then
  warn "TLS cert not found at $TLS_DIR/server.crt — frontend HTTPS check may fail"
  warn "Generate with: node scripts/dev.mjs up --host $LAN_IP"
else
  ok "TLS cert found at $TLS_DIR"
fi

# ── 2. Start the stack ─────────────────────────────────────────────────────────

if [[ "$DO_START" == "true" ]]; then
  header "Starting stack"
  info "Running: npm run docker:start (from $ROOT)"
  if npm run docker:start --prefix "$ROOT" 2>&1; then
    ok "npm run docker:start exited 0"
  else
    fail "npm run docker:start failed"; exit 1
  fi
fi

# ── 3. Wait for containers ─────────────────────────────────────────────────────

header "Container readiness"

# Backend has a healthcheck; others just need to be running.
if wait_healthy "isego-deploy-backend" 90; then
  ok "isego-deploy-backend is healthy"
else
  fail "isego-deploy-backend did not become healthy"
fi

for container in isego-deploy-ca isego-deploy-relayer isego-deploy-frontend isego-deploy-blockchain-audit; do
  if wait_running "$container" 60; then
    ok "$container is running"
  else
    fail "$container did not start within 60s"
  fi
done

# ── 4. Direct service health checks ───────────────────────────────────────────

header "Service health endpoints (direct ports)"

check_json   "Backend /health"      "http://localhost:3000/health"   ".status"  "ok"
check_json   "Relayer /health"      "http://localhost:4001/health"   ".status"  "ok"
check_http   "CA /health"           "http://localhost:4000/health"   200
check_http   "Frontend (nginx)"     "https://$LAN_IP:5173/"          200  -k
check_http   "Blockchain audit UI"  "http://localhost:4174/"         200

# ── 5. Relayer readiness ───────────────────────────────────────────────────────

header "Relayer readiness probe"

READY_STATUS=$(curl -sk --max-time 5 "http://localhost:4001/ready" | jq -r '.status' 2>/dev/null || echo "<err>")
if [[ "$READY_STATUS" == "ok" || "$READY_STATUS" == "degraded" ]]; then
  ok "Relayer /ready → status = \"$READY_STATUS\""
else
  warn "Relayer /ready → status = \"$READY_STATUS\" (may need blockchain to be ready)"
fi

# ── 6. Nginx proxy routing ─────────────────────────────────────────────────────

header "Nginx proxy routing (through frontend :5173)"

# Backend API proxied at /api/ — a missing route should be 404, not 502.
check_not_5xx "nginx → backend /api/elections/nonexistent" \
  "https://$LAN_IP:5173/api/elections/00000000-0000-0000-0000-000000000000" -k

# Relayer proxied at /api/votes — POST with empty body should be 4xx, not 502.
VOTES_STATUS=$(curl -sk -X POST -H "Content-Type: application/json" -d '{}' \
  -o /dev/null -w '%{http_code}' --max-time 5 -k \
  "https://$LAN_IP:5173/api/votes" 2>/dev/null || echo "000")
if [[ "$VOTES_STATUS" =~ ^4[0-9][0-9]$ ]]; then
  ok "nginx → relayer /api/votes (POST empty) → HTTP $VOTES_STATUS (proxy ok)"
elif [[ "$VOTES_STATUS" == "000" ]]; then
  fail "nginx → relayer /api/votes → connection failed"
else
  fail "nginx → relayer /api/votes → unexpected HTTP $VOTES_STATUS"
fi

# CA proxied at /ca/api/ — health accessible as /ca/api/health is not registered,
# so we test with a known 404 path to verify the proxy link is not 502.
check_not_5xx "nginx → CA /ca/api/ proxy reachable" \
  "https://$LAN_IP:5173/ca/api/elections/00000000-0000-0000-0000-000000000000/register" -k

# Static artifacts proxied at /artifacts/ — 404 from backend is fine.
check_not_5xx "nginx → backend /artifacts/ proxy reachable" \
  "https://$LAN_IP:5173/artifacts/nonexistent" -k

# ── 7. Docker container status ─────────────────────────────────────────────────

header "Container status"

CONTAINERS=(
  isego-deploy-backend
  isego-deploy-ca
  isego-deploy-relayer
  isego-deploy-frontend
  isego-deploy-blockchain-audit
)

ALL_RUNNING=true
for c in "${CONTAINERS[@]}"; do
  state=$(docker inspect --format='{{.State.Status}}' "$c" 2>/dev/null | tr -d '[:space:]') || state="missing"
  [[ -n "$state" ]] || state="missing"
  health=$(docker inspect --format='{{if .State.Health}}{{.State.Health.Status}}{{else}}-{{end}}' "$c" 2>/dev/null | tr -d '[:space:]') || health="-"
  [[ -n "$health" ]] || health="-"
  if [[ "$state" == "running" ]]; then
    ok "$c  state=$state  health=$health"
  else
    fail "$c  state=$state  health=$health"
    ALL_RUNNING=false
  fi
done

# ── 8. Stop the stack ──────────────────────────────────────────────────────────

if [[ "$DO_STOP" == "true" ]]; then
  header "Stopping stack"
  info "Running: npm run docker:stop"
  if npm run docker:stop --prefix "$ROOT" 2>&1; then
    ok "npm run docker:stop exited 0"
  else
    warn "npm run docker:stop reported errors (containers may already be stopped)"
  fi
fi

# ── 9. Summary ─────────────────────────────────────────────────────────────────

echo
echo -e "${BOLD}════════════════════════════════${RESET}"
echo -e "${BOLD}  Smoke test results${RESET}"
echo -e "${BOLD}════════════════════════════════${RESET}"
echo -e "  ${GREEN}Passed${RESET}: $PASS_COUNT"
echo -e "  ${RED}Failed${RESET}: $FAIL_COUNT"
echo -e "${BOLD}════════════════════════════════${RESET}"
echo

if (( FAIL_COUNT > 0 )); then
  echo -e "${RED}${BOLD}FAILED${RESET} — $FAIL_COUNT check(s) did not pass."
  exit 1
else
  echo -e "${GREEN}${BOLD}ALL CHECKS PASSED${RESET}"
  exit 0
fi

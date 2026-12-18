#!/usr/bin/env bash
# dev.sh — Lifecycle manager for TrusteeRouter (long-lived ISEGO infra).
#
# Usage: ./dev.sh [start|stop|restart|status|logs]
#
# Reads ports from .env so the script and the process share a single
# source of truth. Ensures previous processes on those ports are cleaned
# up before starting a new one.
set -euo pipefail

cd "$(dirname "$0")"

if [[ "$#" -eq 0 ]]; then
  printf '[ERROR] Action is required. Usage: ./dev.sh [start|stop|restart|status|logs]\n' >&2
  exit 1
fi
if [[ "$1" == "--help" || "$1" == "-h" ]]; then
  printf 'Usage: ./dev.sh [start|stop|restart|status|logs]\n'
  exit 0
fi
ACTION="$1"
PID_FILE="data/router-dev.pid"
LOG_FILE="data/router-dev.log"

# Read ports from .env (same source of truth the server uses)
read_env_var() {
  local name="$1" default="$2"
  if [[ -f .env ]]; then
    local value
    value="$(grep "^${name}=" .env 2>/dev/null | tail -1 | cut -d= -f2- || true)"
    if [[ -n "$value" ]]; then
      echo "$value"
      return
    fi
  fi
  echo "$default"
}

HTTP_PORT="$(read_env_var ROUTER_HTTP_PORT 5001)"
WS_PORT="$(read_env_var ROUTER_WS_PORT 8090)"

info()  { echo "[INFO]  $1"; }
ok()    { echo "[OK]    $1"; }
error() { echo "[ERROR] $1" >&2; }

pids_on_port() {
  lsof -tiTCP:"$1" -sTCP:LISTEN 2>/dev/null | sort -u || true
}

kill_port() {
  local port="$1" pids
  pids="$(pids_on_port "$port")"
  [[ -z "$pids" ]] && return 0

  info "Freeing port $port..."
  while read -r pid; do
    [[ -n "$pid" ]] && kill "$pid" 2>/dev/null || true
  done <<< "$pids"

  for _ in $(seq 1 10); do
    pids="$(pids_on_port "$port")"
    [[ -z "$pids" ]] && return 0
    sleep 0.5
  done

  # Force kill as last resort
  while read -r pid; do
    [[ -n "$pid" ]] && kill -9 "$pid" 2>/dev/null || true
  done <<< "$pids"
}

free_ports() {
  kill_port "$HTTP_PORT"
  kill_port "$WS_PORT"
}

is_running() {
  [[ -f "$PID_FILE" ]] || return 1
  local pid
  pid="$(cat "$PID_FILE")"
  if kill -0 "$pid" 2>/dev/null; then
    return 0
  fi
  rm -f "$PID_FILE"
  return 1
}

resolve_tsx() {
  if [ -x "./node_modules/.bin/tsx" ]; then
    printf '%s' "./node_modules/.bin/tsx"
  elif [ -x "../../node_modules/.bin/tsx" ]; then
    printf '%s' "../../node_modules/.bin/tsx"
  else
    return 1
  fi
}

ensure_dependencies() {
  if resolve_tsx >/dev/null 2>&1; then
    return 0
  fi
  error "tsx not found. Run: npm run setup"
  exit 1
}

start_server() {
  ensure_dependencies

  if is_running; then
    ok "TrusteeRouter already running (PID $(cat "$PID_FILE"), HTTP=$HTTP_PORT, WS=$WS_PORT)"
    return 0
  fi

  free_ports
  mkdir -p data

  : > "$LOG_FILE"
  info "Starting TrusteeRouter (HTTP=$HTTP_PORT, WS=$WS_PORT)..."

  local tsx_bin
  tsx_bin="$(resolve_tsx)" || { error "tsx not found. Run: npm run setup"; exit 1; }
  nohup "$tsx_bin" src/server.ts >> "$LOG_FILE" 2>&1 &
  echo $! > "$PID_FILE"

  # Wait for health
  for _ in $(seq 1 30); do
    if curl -fsS --max-time 1 "http://127.0.0.1:${HTTP_PORT}/health" >/dev/null 2>&1; then
      ok "TrusteeRouter active on http://127.0.0.1:${HTTP_PORT}"
      info "Log: $LOG_FILE"
      return 0
    fi
    # Check process is still alive
    if ! is_running; then
      error "Process died during startup. Last log lines:"
      tail -20 "$LOG_FILE" >&2
      exit 1
    fi
    sleep 0.5
  done

  error "TrusteeRouter did not respond within 15s. See $LOG_FILE"
  exit 1
}

stop_server() {
  if is_running; then
    local pid
    pid="$(cat "$PID_FILE")"
    info "Stopping TrusteeRouter (PID $pid)..."
    kill "$pid" 2>/dev/null || true

    for _ in $(seq 1 10); do
      if ! kill -0 "$pid" 2>/dev/null; then
        rm -f "$PID_FILE"
        ok "TrusteeRouter stopped"
        break
      fi
      sleep 0.5
    done
  else
    info "No TrusteeRouter process running"
  fi

  free_ports
  rm -f "$PID_FILE"
}

show_status() {
  if is_running; then
    ok "TrusteeRouter running (PID $(cat "$PID_FILE"), HTTP=$HTTP_PORT, WS=$WS_PORT)"
  else
    info "TrusteeRouter stopped"
    local http_pids ws_pids
    http_pids="$(pids_on_port "$HTTP_PORT")"
    ws_pids="$(pids_on_port "$WS_PORT")"
    [[ -n "$http_pids" ]] && info "  Port HTTP $HTTP_PORT in use by PID: $http_pids"
    [[ -n "$ws_pids" ]]   && info "  Port WS $WS_PORT in use by PID: $ws_pids"
  fi
}

show_logs() {
  if [[ -f "$LOG_FILE" ]]; then
    tail -n 80 "$LOG_FILE"
  else
    info "No log file yet"
  fi
}

case "$ACTION" in
  start)   start_server ;;
  stop)    stop_server ;;
  restart)
    ensure_dependencies
    stop_server || true
    start_server
    ;;
  status)  show_status ;;
  logs)    show_logs ;;
  *)
    error "Usage: ./dev.sh [start|stop|restart|status|logs]"
    exit 1
    ;;
esac

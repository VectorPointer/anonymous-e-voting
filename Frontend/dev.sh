#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

if [ "$#" -eq 0 ]; then
  printf '[ERROR] Action is required. Usage: ./dev.sh [start|stop|restart|status|logs]\n' >&2
  exit 1
fi
if [ "$1" = "--help" ] || [ "$1" = "-h" ]; then
  printf 'Usage: ./dev.sh [start|stop|restart|status|logs]\n'
  exit 0
fi
ACTION="$1"
PID_FILE=".vite-dev.pid"
LOG_FILE=".vite-dev.log"
NODE_VERSION="$(tr -d '[:space:]' < .nvmrc)"
FRONTEND_PORT="${FRONTEND_PORT:-5173}"

info() {
  echo "[INFO] $1"
}

ok() {
  echo "[OK] $1"
}

error() {
  echo "[ERROR] $1" >&2
}

ensure_node() {
  if ! use_system_node_if_compatible; then
    load_nvm
    return 0
  fi

  ok "Using system Node: $(node -v)"
  ok "Using system npm: $(npm -v)"
}

load_nvm() {
  export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"

  if [ ! -s "$NVM_DIR/nvm.sh" ]; then
    error "nvm is not installed. Run ./setup.sh first."
    exit 1
  fi

  # shellcheck disable=SC1090
  source "$NVM_DIR/nvm.sh" --no-use
  nvm use "${NODE_VERSION}" >/dev/null
}

use_system_node_if_compatible() {
  if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
    return 1
  fi

  local current_major
  current_major="$(node -v | sed 's/^v//' | cut -d. -f1)"
  [ "$current_major" = "$NODE_VERSION" ]
}

pids_listening_on_port() {
  local port="$1"

  lsof -tiTCP:"$port" -sTCP:LISTEN 2>/dev/null | sort -u
}

wait_for_frontend() {
  local port="$1"

  for _ in $(seq 1 20); do
    FRONTEND_HEALTH_PORT="$port" node --input-type=module -e "
      const port = Number(process.env.FRONTEND_HEALTH_PORT);
      fetch(\`http://127.0.0.1:\${port}\`)
        .then((response) => process.exit(response.ok ? 0 : 1))
        .catch(() => process.exit(1));
    " >/dev/null 2>&1 && return 0
    sleep 1
  done

  return 1
}

stop_conflicting_processes() {
  local port="$1"
  local pids=""

  pids="$(pids_listening_on_port "$port" || true)"
  if [ -z "$pids" ]; then
    return 0
  fi

  info "Stopping previous processes on port ${port}..."
  while read -r pid; do
    [ -n "$pid" ] && kill "$pid" >/dev/null 2>&1 || true
  done <<< "$pids"

  for _ in $(seq 1 10); do
    pids="$(pids_listening_on_port "$port" || true)"
    if [ -z "$pids" ]; then
      ok "Port ${port} is now free"
      return 0
    fi
    sleep 1
  done

  while read -r pid; do
    [ -n "$pid" ] && kill -9 "$pid" >/dev/null 2>&1 || true
  done <<< "$pids"
}

spawn_detached() {
  if command -v setsid >/dev/null 2>&1; then
    setsid "$@" </dev/null >>"$LOG_FILE" 2>&1 &
    return 0
  fi

  nohup "$@" </dev/null >>"$LOG_FILE" 2>&1 &
}

resolve_vite() {
  if [ -x "./node_modules/.bin/vite" ]; then
    printf '%s' "./node_modules/.bin/vite"
  elif [ -x "../node_modules/.bin/vite" ]; then
    printf '%s' "../node_modules/.bin/vite"
  else
    return 1
  fi
}

ensure_dependencies() {
  if resolve_vite >/dev/null 2>&1; then
    return 0
  fi
  error "vite not found. Run: npm run setup"
  exit 1
}

start_server() {
  ensure_node
  ensure_dependencies

  if is_running; then
    ok "Frontend already running with PID $(cat "$PID_FILE")"
    return 0
  fi

  stop_conflicting_processes "$FRONTEND_PORT"

  : > "$LOG_FILE"
  info "Starting Vite in background..."
  local vite_bin
  vite_bin="$(resolve_vite)" || { error "vite not found. Run: npm run setup"; exit 1; }
  spawn_detached "$vite_bin" --host 0.0.0.0
  echo $! > "$PID_FILE"

  if is_running && wait_for_frontend "$FRONTEND_PORT"; then
    ok "Frontend active on http://localhost:${FRONTEND_PORT}"
    info "Log: $LOG_FILE"
  else
    error "Failed to start frontend. Check $LOG_FILE"
    exit 1
  fi
}

is_running() {
  if [ ! -f "$PID_FILE" ]; then
    return 1
  fi

  local pid
  pid="$(cat "$PID_FILE")"

  if kill -0 "$pid" >/dev/null 2>&1; then
    return 0
  fi

  rm -f "$PID_FILE"
  return 1
}

stop_server() {
  if ! is_running; then
    info "No frontend process running"
  else
    local pid
    pid="$(cat "$PID_FILE")"
    info "Stopping frontend (PID $pid)..."
    kill "$pid"

    for _ in $(seq 1 10); do
      if ! kill -0 "$pid" >/dev/null 2>&1; then
        rm -f "$PID_FILE"
        ok "Frontend stopped"
        break
      fi
      sleep 1
    done
  fi

  stop_conflicting_processes "$FRONTEND_PORT"
  rm -f "$PID_FILE"
}

show_status() {
  if is_running; then
    ok "Frontend running with PID $(cat "$PID_FILE")"
  else
    info "Frontend stopped"
  fi
}

show_logs() {
  if [ -f "$LOG_FILE" ]; then
    tail -n 50 "$LOG_FILE"
  else
    info "No log file yet"
  fi
}

case "$ACTION" in
  start)
    start_server
    ;;
  stop)
    stop_server
    ;;
  restart)
    ensure_node
    ensure_dependencies
    stop_server || true
    start_server
    ;;
  status)
    show_status
    ;;
  logs)
    show_logs
    ;;
  *)
    error "Usage: ./dev.sh [start|stop|restart|status|logs]"
    exit 1
    ;;
esac

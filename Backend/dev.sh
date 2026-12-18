#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

if [ "$#" -eq 0 ]; then
  printf '[ERROR] Action is required. Usage: ./dev.sh [run|start|stop|restart|status|logs|sync|load-test-user]\n' >&2
  exit 1
fi
if [ "$1" = "--help" ] || [ "$1" = "-h" ]; then
  printf 'Usage: ./dev.sh [run|start|stop|restart|status|logs|sync|load-test-user]\n'
  exit 0
fi
ACTION="$1"
PID_FILE=".backend-dev.pid"
LOG_FILE=".backend-dev.log"
SYNC_LOG_FILE=".backend-db-sync.log"
ENV_FILE=".env"
REQUIRED_NODE_MAJOR=22
NODE_VERSION="$(tr -d '[:space:]' < .nvmrc 2>/dev/null || printf '%s' "$REQUIRED_NODE_MAJOR")"

info() {
  echo "[INFO] $1"
}

ok() {
  echo "[OK] $1"
}

warn() {
  echo "[WARN] $1"
}

error() {
  echo "[ERROR] $1" >&2
}

augment_crypto_toolchain_path() {
  if [ -d "$HOME/.cargo/bin" ]; then
    PATH="$HOME/.cargo/bin:$PATH"
  fi

  if [ -d "$HOME/.local/bin" ]; then
    PATH="$HOME/.local/bin:$PATH"
  fi

  export PATH
}

docker_available() {
  command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1
}

docker_compose_available() {
  if docker compose version >/dev/null 2>&1; then
    return 0
  fi

  command -v docker-compose >/dev/null 2>&1 &&
    docker-compose version >/dev/null 2>&1
}

docker_compose() {
  if docker compose version >/dev/null 2>&1; then
    docker compose "$@"
    return 0
  fi

  docker-compose "$@"
}

load_nvm() {
  export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"

  if [ ! -s "$NVM_DIR/nvm.sh" ]; then
    error "nvm is not installed. Run ./setup.sh or install Node ${NODE_VERSION} manually."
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

wait_for_healthcheck() {
  local port="$1"

  for _ in $(seq 1 60); do
    BACKEND_PORT="$port" node --input-type=module -e "
      const port = Number(process.env.BACKEND_PORT);
      fetch(\`http://127.0.0.1:\${port}/health\`)
        .then((response) => process.exit(response.ok ? 0 : 1))
        .catch(() => process.exit(1));
    " >/dev/null 2>&1 && return 0
    sleep 1
  done

  return 1
}

stop_backend_container_if_running() {
  if ! docker_available; then
    return 0
  fi

  if docker ps --format '{{.Names}}' | grep -q '^isego-backend$'; then
    info "Stopping existing backend Docker container..."
    docker stop isego-backend >/dev/null || true
  fi
}

stop_conflicting_processes() {
  local port="$1"
  local pids=""

  stop_backend_container_if_running
  pids="$(pids_listening_on_port "$port" || true)"

  if [ -z "$pids" ]; then
    return 0
  fi

  info "Stopping previous backend listener(s) on port ${port}..."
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

  warn "Forcing remaining backend listener(s) on port ${port} to stop..."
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

strip_wrapping_quotes() {
  local value="$1"

  if [[ "$value" == \"*\" && "$value" == *\" ]]; then
    value="${value#\"}"
    value="${value%\"}"
  fi

  if [[ "$value" == \'*\' && "$value" == *\' ]]; then
    value="${value#\'}"
    value="${value%\'}"
  fi

  printf '%s\n' "$value"
}

env_value() {
  local key="$1"
  local default_value="${2:-}"
  local value=""

  if [ -f "$ENV_FILE" ]; then
    value="$(grep -E "^${key}=" "$ENV_FILE" | tail -n 1 | cut -d= -f2- || true)"
    value="${value%$'\r'}"
    value="$(strip_wrapping_quotes "$value")"
  fi

  if [ -n "$value" ]; then
    printf '%s\n' "$value"
  else
    printf '%s\n' "$default_value"
  fi
}

database_url() {
  local configured_url
  configured_url="$(env_value DATABASE_URL "")"
  if [ -n "$configured_url" ]; then
    printf '%s\n' "$configured_url"
    return 0
  fi

  local user password db_name port
  user="$(env_value POSTGRES_USER "isego")"
  password="$(env_value POSTGRES_PASSWORD "isego_dev_password")"
  db_name="$(env_value POSTGRES_DB "isego")"
  port="$(env_value POSTGRES_PORT "5432")"

  printf 'postgresql://%s:%s@localhost:%s/%s\n' "$user" "$password" "$port" "$db_name"
}

parse_database_endpoint() {
  DATABASE_URL_VALUE="$1" node --input-type=module -e "
    const raw = process.env.DATABASE_URL_VALUE;
    const normalized = raw
      .replace(/^postgresql:\/\//, 'http://')
      .replace(/^postgres:\/\//, 'http://');
    const parsed = new URL(normalized);
    process.stdout.write(\`\${parsed.hostname} \${parsed.port || '5432'}\`);
  "
}

can_reach_database() {
  local db_url="$1"
  DB_URL_TO_CHECK="$db_url" node --input-type=module -e "
    import net from 'node:net';

    const raw = process.env.DB_URL_TO_CHECK;
    const normalized = raw
      .replace(/^postgresql:\/\//, 'http://')
      .replace(/^postgres:\/\//, 'http://');
    const parsed = new URL(normalized);

    const socket = net.createConnection({
      host: parsed.hostname,
      port: Number(parsed.port || 5432),
    });

    const timer = setTimeout(() => {
      socket.destroy();
      process.exit(1);
    }, 1500);

    socket.once('connect', () => {
      clearTimeout(timer);
      socket.end();
      process.exit(0);
    });

    socket.once('error', () => {
      clearTimeout(timer);
      process.exit(1);
    });
  " >/dev/null 2>&1
}

ensure_env_file() {
  if [ ! -f "$ENV_FILE" ]; then
    error "Missing $ENV_FILE. Create it explicitly from .env.example and fill required values."
    exit 1
  fi
}

ensure_node() {
  augment_crypto_toolchain_path

  if ! use_system_node_if_compatible; then
    load_nvm
    augment_crypto_toolchain_path
    return 0
  fi

  ok "Using system Node: $(node -v)"
  ok "Using system npm: $(npm -v)"
}

resolve_tsx() {
  if [ -x "./node_modules/.bin/tsx" ]; then
    printf '%s' "./node_modules/.bin/tsx"
  elif [ -x "../node_modules/.bin/tsx" ]; then
    printf '%s' "../node_modules/.bin/tsx"
  else
    echo "[ERROR] tsx not found. Run: npm install" >&2; exit 1
  fi
}

ensure_dependencies() {
  if [ -d "node_modules" ]; then
    return 0
  fi

  info "Installing dependencies..."
  if npm install --no-audit --no-fund >"$LOG_FILE" 2>&1; then
    ok "Dependencies installed"
    return 0
  fi

  error "Dependency installation failed. Recent output:"
  tail -n 40 "$LOG_FILE"
  exit 1
}

docker_accessible() {
  docker_available
}

start_postgres_with_docker_run() {
  local user password db_name port
  user="$(env_value POSTGRES_USER "isego")"
  password="$(env_value POSTGRES_PASSWORD "isego_dev_password")"
  db_name="$(env_value POSTGRES_DB "isego")"
  port="$(env_value POSTGRES_PORT "5432")"

  info "Starting PostgreSQL via docker run..."
  docker volume create isego-postgres-data >/dev/null
  docker run -d \
    --name isego-postgres \
    --restart unless-stopped \
    -e "POSTGRES_USER=${user}" \
    -e "POSTGRES_PASSWORD=${password}" \
    -e "POSTGRES_DB=${db_name}" \
    -p "${port}:5432" \
    -v isego-postgres-data:/var/lib/postgresql/data \
    postgres:17-alpine >/dev/null
}

start_postgres_with_docker() {
  if ! docker_accessible; then
    return 1
  fi

  if docker ps --format '{{.Names}}' | grep -q '^isego-postgres$'; then
    ok "PostgreSQL already running in Docker"
    return 0
  fi

  if docker ps -a --format '{{.Names}}' | grep -q '^isego-postgres$'; then
    info "Starting existing PostgreSQL container..."
    docker start isego-postgres >/dev/null
    return 0
  fi

  if docker_compose_available; then
    info "Starting PostgreSQL via Docker Compose..."
    docker_compose up -d postgres >/dev/null
    return $?
  fi

  start_postgres_with_docker_run
}

wait_for_database() {
  local db_url="$1"

  for attempt in $(seq 1 15); do
    if can_reach_database "$db_url"; then
      ok "Database connection available"
      return 0
    fi

    info "Waiting for database... (${attempt}/15)"
    sleep 2
  done

  return 1
}

ensure_database() {
  local db_url host_port host port
  db_url="$(database_url)"
  host_port="$(parse_database_endpoint "$db_url")"
  host="${host_port% *}"
  port="${host_port#* }"

  if can_reach_database "$db_url"; then
    ok "Database ready"
    return 0
  fi

  warn "Database not reachable. Trying Docker..."

  if start_postgres_with_docker && wait_for_database "$db_url"; then
    return 0
  fi

  error "Could not reach the database at ${host}:${port}."
  error "Start PostgreSQL manually or grant Docker access, then retry."
  exit 1
}

sync_database_schema() {
  info "Syncing database schema..."

  for _attempt in 1 2 3; do
    if npm run -s db:sync >"$SYNC_LOG_FILE" 2>&1; then
      ok "Database schema synced"
      rm -f "$SYNC_LOG_FILE"
      return 0
    fi
    [ "$_attempt" -lt 3 ] && { warn "Schema sync failed (attempt ${_attempt}/3), retrying..."; sleep 3; }
  done

  error "Database schema sync failed. Recent output:"
  tail -n 40 "$SYNC_LOG_FILE"
  exit 1
}

ensure_crypto_core_artifacts() {
  local script_path="../Circuit-ZK/scripts/build-crypto-core.mjs"
  if [ ! -f "$script_path" ]; then
    return 0
  fi

  info "Ensuring crypto-core pkg/ matches the canonical build spec..."
  if ! node "$script_path"; then
    error "Failed to build crypto-core artifacts. See output above."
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

start_server() {
  if is_running; then
    ok "Backend already running with PID $(cat "$PID_FILE")"
    return 0
  fi

  local port
  port="$(env_value PORT "3000")"

  ensure_database
  ensure_crypto_core_artifacts
  sync_database_schema
  stop_conflicting_processes "$port"

  : > "$LOG_FILE"
  info "Starting backend in background..."
  spawn_detached "$(resolve_tsx)" watch src/index.ts

  if wait_for_healthcheck "$port"; then
    local listener_pid
    listener_pid="$(pids_listening_on_port "$port" | head -n 1 || true)"
    if [ -n "$listener_pid" ]; then
      echo "$listener_pid" > "$PID_FILE"
    else
      rm -f "$PID_FILE"
    fi
    ok "Backend active on http://localhost:${port}"
    info "Logs: $LOG_FILE"
    return 0
  fi

  error "The backend exited right after launch. Recent log output:"
  if [ -f "$LOG_FILE" ]; then
    tail -n 40 "$LOG_FILE"
  fi
  exit 1
}

run_server_foreground() {
  if is_running; then
    error "Backend already running with PID $(cat "$PID_FILE"). Use ./dev.sh stop or ./dev.sh restart."
    exit 1
  fi

  local port
  port="$(env_value PORT "3000")"

  ensure_database
  ensure_crypto_core_artifacts
  sync_database_schema
  stop_conflicting_processes "$port"

  ok "Backend on http://localhost:${port} (watch mode)"
  exec "$(resolve_tsx)" watch src/index.ts
}

stop_orphan_tsx_watchers() {
  local pids
  pids="$(pgrep -f "Backend/node_modules/tsx.*src/index.ts" 2>/dev/null || true)"
  pids+=$'\n'
  pids+="$(pgrep -f "tsx watch src/index.ts" 2>/dev/null || true)"
  pids="$(printf '%s\n' "$pids" | sort -u | grep -v '^$' || true)"

  if [ -z "$pids" ]; then
    return 0
  fi

  info "Stopping orphan backend tsx process(es)..."
  while read -r pid; do
    [ -n "$pid" ] && kill "$pid" >/dev/null 2>&1 || true
  done <<< "$pids"

  for _ in $(seq 1 5); do
    pids="$(pgrep -f "Backend/node_modules/tsx.*src/index.ts" 2>/dev/null || true)$(pgrep -f "tsx watch src/index.ts" 2>/dev/null || true)"
    [ -z "$pids" ] && return 0
    sleep 1
  done

  warn "Forcing remaining backend tsx process(es) to stop..."
  pkill -9 -f "Backend/node_modules/tsx.*src/index.ts" >/dev/null 2>&1 || true
  pkill -9 -f "tsx watch src/index.ts" >/dev/null 2>&1 || true
}

stop_server() {
  local port
  port="$(env_value PORT "3000")"

  if ! is_running; then
    info "No backend process managed by dev.sh is running"
  else
    local pid
    pid="$(cat "$PID_FILE")"
    info "Stopping backend (PID $pid)..."
    kill "$pid"

    for _ in $(seq 1 10); do
      if ! kill -0 "$pid" >/dev/null 2>&1; then
        rm -f "$PID_FILE"
        ok "Backend stopped"
        break
      fi
      sleep 1
    done
  fi

  stop_conflicting_processes "$port"
  stop_orphan_tsx_watchers
  rm -f "$PID_FILE"
}

show_status() {
  if is_running; then
    ok "Backend active with PID $(cat "$PID_FILE")"
    return 0
  fi

  info "Backend stopped"
}

show_logs() {
  if [ -f "$LOG_FILE" ]; then
    tail -n 50 "$LOG_FILE"
    return 0
  fi

  info "No log file found yet"
}

load_test_user() {
  ensure_database
  sync_database_schema
  info "Loading isolated testing user..."
  npm run -s load:test-user
}

case "$ACTION" in
  start)
    ensure_env_file
    ensure_node
    ensure_dependencies
    start_server
    ;;
  run)
    ensure_env_file
    ensure_node
    ensure_dependencies
    run_server_foreground
    ;;
  stop)
    stop_server
    ;;
  restart)
    ensure_env_file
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
  sync)
    ensure_env_file
    ensure_node
    ensure_dependencies
    ensure_database
    sync_database_schema
    ;;
  load-test-user)
    ensure_env_file
    ensure_node
    ensure_dependencies
    load_test_user
    ;;
  *)
    error "Usage: ./dev.sh [run|start|stop|restart|status|logs|sync|load-test-user]"
    exit 1
    ;;
esac

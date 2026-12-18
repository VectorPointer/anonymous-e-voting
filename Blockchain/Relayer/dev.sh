#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

ACTION=""
if [[ $# -gt 0 && "$1" != --* ]]; then
  ACTION="$1"
  shift
fi

PID_FILE=".relayer-dev.pid"
LOG_FILE=".relayer-dev.log"
ENV_FILE="${RELAYER_ENV_FILE:-.env}"
NODE_VERSION="$(tr -d '[:space:]' < .nvmrc 2>/dev/null || printf '%s' '22')"
RELAYER_PORT_OVERRIDE="${RELAYER_PORT:-}"
DEFAULT_RELAYER_REGISTRY_PATH="../.cache/relayer/registry.json"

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

usage() {
  cat <<'EOF'
Usage: ./dev.sh [run|start|stop|restart|status|logs|check] [--env-file <path>] [--port <number>]
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --env-file)
      ENV_FILE="$2"
      shift 2
      ;;
    --port)
      RELAYER_PORT_OVERRIDE="$2"
      shift 2
      ;;
    --help|-h)
      usage
      exit 0
      ;;
    *)
      error "Unknown argument: $1"
      usage
      exit 1
      ;;
  esac
done

if [ -z "$ACTION" ]; then
  error "Action is required."
  usage
  exit 1
fi

docker_available() {
  command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1
}

docker_compose_available() {
  if docker compose version >/dev/null 2>&1; then
    return 0
  fi

  command -v docker-compose >/dev/null 2>&1 && docker-compose version >/dev/null 2>&1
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
    error "nvm is not installed. Run ./setup.sh first or install Node ${NODE_VERSION} manually."
    exit 1
  fi

  # shellcheck disable=SC1090
  source "$NVM_DIR/nvm.sh" --no-use
  nvm use "$NODE_VERSION" >/dev/null
}

use_system_node_if_compatible() {
  if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
    return 1
  fi

  local current_major
  current_major="$(node -v | sed 's/^v//' | cut -d. -f1)"
  [ "$current_major" = "$NODE_VERSION" ]
}

ensure_node() {
  if use_system_node_if_compatible; then
    ok "Using system Node: $(node -v)"
    ok "Using system npm: $(npm -v)"
    return 0
  fi

  load_nvm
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

  info "Installing dependencies..."
  if npm install --no-audit --no-fund >"$LOG_FILE" 2>&1; then
    ok "Dependencies installed"
    return 0
  fi

  error "Dependency installation failed. Recent output:"
  tail -n 40 "$LOG_FILE"
  exit 1
}

ensure_env_file() {
  if [ -f "$ENV_FILE" ]; then
    return 0
  fi

  error "Missing environment file $ENV_FILE. Create it explicitly from .env.example and fill required values."
  exit 1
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

  if [[ -n "${!key:-}" ]]; then
    printf '%s\n' "${!key}"
    return 0
  fi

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

resolve_relayer_port() {
  if [ -n "$RELAYER_PORT_OVERRIDE" ]; then
    printf '%s\n' "$RELAYER_PORT_OVERRIDE"
    return 0
  fi

  env_value PORT "4001"
}

database_url() {
  local configured_url
  configured_url="$(env_value DATABASE_URL "")"
  if [ -n "$configured_url" ]; then
    printf '%s\n' "$configured_url"
    return 0
  fi

  local user password db_name port
  user="$(env_value POSTGRES_USER "isego_relayer")"
  password="$(env_value POSTGRES_PASSWORD "isego_dev_password")"
  db_name="$(env_value POSTGRES_DB "isego_relayer")"
  port="$(env_value POSTGRES_PORT "5434")"

  printf 'postgresql://%s:%s@localhost:%s/%s\n' "$user" "$password" "$port" "$db_name"
}

receipt_signing_key() {
  env_value RELAYER_RECEIPT_SIGNING_KEY "dev-relayer-receipt-signing-key-change-in-production"
}

relayer_registry_path() {
  env_value RELAYER_REGISTRY_PATH "$DEFAULT_RELAYER_REGISTRY_PATH"
}

ensure_relayer_registry() {
  local registry_path
  registry_path="$(relayer_registry_path)"

  if node ./scripts/relayer-registry.mjs init --registry-path "$registry_path" >"$LOG_FILE" 2>&1; then
    ok "Relayer registry ready: $registry_path"
    return 0
  fi

  error "Failed to prepare the relayer registry. Recent output:"
  tail -n 40 "$LOG_FILE"
  exit 1
}

can_reach_database() {
  DB_URL_TO_CHECK="$1" node --input-type=module -e "
    import pg from 'pg';
    const client = new pg.Client({
      connectionString: process.env.DB_URL_TO_CHECK,
      connectionTimeoutMillis: 1500,
    });
    try {
      await client.connect();
      await client.query('SELECT 1');
      await client.end();
      process.exit(0);
    } catch {
      try { await client.end(); } catch {}
      process.exit(1);
    }
  " >/dev/null 2>&1
}

start_postgres_with_docker_run() {
  local user password db_name port
  user="$(env_value POSTGRES_USER "isego_relayer")"
  password="$(env_value POSTGRES_PASSWORD "isego_dev_password")"
  db_name="$(env_value POSTGRES_DB "isego_relayer")"
  port="$(env_value POSTGRES_PORT "5434")"

  info "Starting relayer PostgreSQL with docker run..."
  docker volume create relayer-postgres-data >/dev/null
  docker run -d \
    --name isego-relayer-postgres \
    --restart unless-stopped \
    -e "POSTGRES_USER=${user}" \
    -e "POSTGRES_PASSWORD=${password}" \
    -e "POSTGRES_DB=${db_name}" \
    -p "${port}:5432" \
    -v relayer-postgres-data:/var/lib/postgresql/data \
    postgres:17-alpine >/dev/null
}

start_postgres_with_docker() {
  if ! docker_available; then
    return 1
  fi

  if docker ps --format '{{.Names}}' | grep -q '^isego-relayer-postgres$'; then
    ok "Relayer PostgreSQL already running in Docker"
    return 0
  fi

  if docker ps -a --format '{{.Names}}' | grep -q '^isego-relayer-postgres$'; then
    info "Starting existing relayer PostgreSQL container..."
    docker start isego-relayer-postgres >/dev/null
    return 0
  fi

  if docker_compose_available; then
    info "Starting relayer PostgreSQL with Docker Compose..."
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
  local db_url
  db_url="$(database_url)"

  if can_reach_database "$db_url"; then
    ok "Database ready"
    return 0
  fi

  warn "Relayer database not reachable. Trying Docker..."

  if start_postgres_with_docker && wait_for_database "$db_url"; then
    return 0
  fi

  error "Could not connect to the database at ${db_url}."
  error "Start PostgreSQL manually or grant Docker access, then retry."
  exit 1
}

pids_listening_on_port() {
  local port="$1"
  lsof -tiTCP:"$port" -sTCP:LISTEN 2>/dev/null | sort -u
}

stop_relayer_container_if_running() {
  if ! docker_available; then
    return 0
  fi

  if docker ps --format '{{.Names}}' | grep -q '^isego-relayer$'; then
    info "Stopping existing relayer Docker container..."
    docker stop isego-relayer >/dev/null || true
  fi
}

stop_conflicting_processes() {
  local port="$1"
  local pids=""

  stop_relayer_container_if_running
  pids="$(pids_listening_on_port "$port" || true)"

  if [ -z "$pids" ]; then
    return 0
  fi

  info "Stopping previous relayer listener(s) on port ${port}..."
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

  warn "Forcing remaining relayer listener(s) on port ${port} to stop..."
  while read -r pid; do
    [ -n "$pid" ] && kill -9 "$pid" >/dev/null 2>&1 || true
  done <<< "$pids"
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

reload_running_server() {
  local pid="$1"

  info "Relayer already running with PID $pid; reconciling registry on-the-fly..."
  if kill -HUP "$pid" >/dev/null 2>&1; then
    ok "Relayer notified to reload registry and env:* secrets"
    return 0
  fi

  warn "Could not send SIGHUP to the running relayer; check the PID file or run ./dev.sh start to retry the reload."
  return 1
}

spawn_detached() {
  if command -v setsid >/dev/null 2>&1; then
    setsid "$@" </dev/null >>"$LOG_FILE" 2>&1 &
    return 0
  fi

  nohup "$@" </dev/null >>"$LOG_FILE" 2>&1 &
}

wait_for_healthcheck() {
  local port="$1"
  for _ in $(seq 1 60); do
    RELAYER_HEALTH_PORT="$port" node --input-type=module -e "
      const port = Number(process.env.RELAYER_HEALTH_PORT);
      fetch(\`http://127.0.0.1:\${port}/health\`)
        .then((response) => process.exit(response.ok ? 0 : 1))
        .catch(() => process.exit(1));
    " >/dev/null 2>&1 && return 0
    sleep 1
  done

  return 1
}

pid_listening_on_port() {
  pids_listening_on_port "$1" | head -n 1
}

ensure_crypto_core_artifacts() {
  local script_path="../Circuit-ZK/scripts/build-crypto-core.mjs"
  if [ ! -f "$script_path" ]; then
    return 0
  fi

  info "Ensuring crypto-core pkg/ matches the canonical build spec..."
  if ! node "$script_path"; then
    error "Failed to build crypto-core artifacts."
    exit 1
  fi
}

start_server() {
  local relayer_port db_url signing_key registry_path

  ensure_env_file
  ensure_node
  ensure_dependencies
  ensure_relayer_registry
  ensure_database
  ensure_crypto_core_artifacts

  relayer_port="$(resolve_relayer_port)"
  db_url="$(database_url)"
  signing_key="$(receipt_signing_key)"
  registry_path="$(relayer_registry_path)"

  if is_running; then
    reload_running_server "$(cat "$PID_FILE")"
    return 0
  fi

  stop_conflicting_processes "$relayer_port"

  : > "$LOG_FILE"
  info "Starting relayer in background..."
  local tsx_bin
  tsx_bin="$(resolve_tsx)" || { error "tsx not found. Run: npm run setup"; exit 1; }
  spawn_detached env \
    DOTENV_CONFIG_PATH="$ENV_FILE" \
    PORT="$relayer_port" \
    DATABASE_URL="$db_url" \
    RELAYER_REGISTRY_PATH="$registry_path" \
    RELAYER_RECEIPT_SIGNING_KEY="$signing_key" \
    "$tsx_bin" watch src/server.ts

  if wait_for_healthcheck "$relayer_port"; then
    local listener_pid
    listener_pid="$(pid_listening_on_port "$relayer_port" || true)"
    if [ -n "$listener_pid" ]; then
      echo "$listener_pid" > "$PID_FILE"
    else
      rm -f "$PID_FILE"
    fi
    ok "Relayer active on http://localhost:${relayer_port}"
    info "Logs: $LOG_FILE"
    return 0
  fi

  error "The relayer failed to start. Recent output:"
  if [ -f "$LOG_FILE" ]; then
    tail -n 40 "$LOG_FILE"
  fi
  exit 1
}

run_server_foreground() {
  local relayer_port db_url signing_key registry_path

  ensure_env_file
  ensure_node
  ensure_dependencies
  ensure_relayer_registry
  ensure_database
  ensure_crypto_core_artifacts

  relayer_port="$(resolve_relayer_port)"
  db_url="$(database_url)"
  signing_key="$(receipt_signing_key)"
  registry_path="$(relayer_registry_path)"

  if is_running; then
    error "Relayer already running with PID $(cat "$PID_FILE"). Use ./dev.sh start to reconcile the registry on-the-fly."
    exit 1
  fi

  stop_conflicting_processes "$relayer_port"

  ok "Relayer at http://localhost:${relayer_port} (watch mode)"
  local tsx_bin
  tsx_bin="$(resolve_tsx)" || { error "tsx not found. Run: npm run setup"; exit 1; }
  exec env \
    DOTENV_CONFIG_PATH="$ENV_FILE" \
    PORT="$relayer_port" \
    DATABASE_URL="$db_url" \
    RELAYER_REGISTRY_PATH="$registry_path" \
    RELAYER_RECEIPT_SIGNING_KEY="$signing_key" \
    "$tsx_bin" watch src/server.ts
}

stop_orphan_tsx_watchers() {
  local pids
  pids="$(pgrep -f "Relayer/node_modules/tsx.*src/server.ts" 2>/dev/null || true)"
  pids+=$'\n'
  pids+="$(pgrep -f "tsx watch src/server.ts" 2>/dev/null || true)"
  pids="$(printf '%s\n' "$pids" | sort -u | grep -v '^$' || true)"

  if [ -z "$pids" ]; then
    return 0
  fi

  info "Stopping orphan relayer tsx processes..."
  while read -r pid; do
    [ -n "$pid" ] && kill "$pid" >/dev/null 2>&1 || true
  done <<< "$pids"

  for _ in $(seq 1 5); do
    pids="$(pgrep -f "Relayer/node_modules/tsx.*src/server.ts" 2>/dev/null || true)$(pgrep -f "tsx watch src/server.ts" 2>/dev/null || true)"
    [ -z "$pids" ] && return 0
    sleep 1
  done

  warn "Forcing orphan relayer tsx processes to stop..."
  pkill -9 -f "Relayer/node_modules/tsx.*src/server.ts" >/dev/null 2>&1 || true
  pkill -9 -f "tsx watch src/server.ts" >/dev/null 2>&1 || true
}

stop_server() {
  local relayer_port
  relayer_port="$(resolve_relayer_port)"

  if ! is_running; then
    info "No relayer process managed by dev.sh is running"
  else
    local pid
    pid="$(cat "$PID_FILE")"
    info "Stopping relayer (PID $pid)..."
    kill "$pid" >/dev/null 2>&1 || true

    for _ in $(seq 1 10); do
      if ! kill -0 "$pid" >/dev/null 2>&1; then
        rm -f "$PID_FILE"
        ok "Relayer stopped"
        break
      fi
      sleep 1
    done
  fi

  stop_conflicting_processes "$relayer_port"
  stop_orphan_tsx_watchers
  rm -f "$PID_FILE"
}

show_status() {
  if is_running; then
    ok "Relayer active with PID $(cat "$PID_FILE")"
    return 0
  fi

  info "Relayer stopped"
}

show_logs() {
  if [ -f "$LOG_FILE" ]; then
    tail -n 50 "$LOG_FILE"
    return 0
  fi

  info "No log file yet"
}

check_prerequisites() {
  ensure_env_file
  ensure_node
  ensure_dependencies
  ensure_relayer_registry
  ensure_database
  ensure_crypto_core_artifacts
  ok "Relayer is ready to start"
}

case "$ACTION" in
  start)
    start_server
    ;;
  run)
    run_server_foreground
    ;;
  stop)
    stop_server
    ;;
  restart)
    stop_server || true
    start_server
    ;;
  status)
    show_status
    ;;
  logs)
    show_logs
    ;;
  check)
    check_prerequisites
    ;;
  *)
    usage
    exit 1
    ;;
esac

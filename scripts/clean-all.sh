#!/usr/bin/env bash
# =============================================================================
# clean-all.sh - Stop services and remove local development data
#
# Role: Developer
# Mode: development-local
#
# What this script does:
#   1. Stops local Node.js services.
#   2. Removes local PostgreSQL and Besu containers/volumes.
#   3. Removes local caches, build outputs and module dependencies.
#
# Safety:
#   - Requires --yes before deleting anything.
#   - Prints every high-level target before side effects.
# =============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

CONFIG_FILE=""
CONFIRM=false
INCLUDE_ENV=false

_STATE_ROOT="${XDG_STATE_HOME:-$HOME/.local/state}/pti-project"
PTI_STATE_DIR="${PTI_STATE_DIR:-$_STATE_ROOT}"
PTI_LOG_DIR="${PTI_LOG_DIR:-$_STATE_ROOT/logs}"
BESU_BASE_DATA_DIR="${BESU_BASE_DATA_DIR:-$_STATE_ROOT/besu-local}"

info() { echo "[INFO] $*"; }
ok() { echo "[OK] $*"; }
die() { echo "[ERROR] $*" >&2; exit 1; }

usage() {
  cat <<'USAGE'
Usage: scripts/clean-all.sh [--config <file>] [--include-env] --yes

Stop local services and delete development-only containers, volumes, state,
caches, build outputs and node_modules directories.

Options:
  --config <file>  Optional config file to override default paths.
  --include-env    Also delete generated .env files and .local/development.env.
  --yes            Confirm destructive cleanup.

Exit codes:
  0 on success; non-zero on validation or cleanup failure.
USAGE
  exit "${1:-0}"
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --config) CONFIG_FILE="$2"; shift 2 ;;
    --include-env) INCLUDE_ENV=true; shift ;;
    --yes) CONFIRM=true; shift ;;
    --help|-h) usage 0 ;;
    *) usage 1 ;;
  esac
done

if [[ -n "$CONFIG_FILE" ]]; then
  [[ -f "$CONFIG_FILE" ]] || die "Config file not found: $CONFIG_FILE"
  # shellcheck disable=SC1090
  source "$CONFIG_FILE"
  PTI_STATE_DIR="${PTI_STATE_DIR:-$_STATE_ROOT}"
  PTI_LOG_DIR="${PTI_LOG_DIR:-$_STATE_ROOT/logs}"
  BESU_BASE_DATA_DIR="${BESU_BASE_DATA_DIR:-$_STATE_ROOT/besu-local}"
fi

if [[ "$CONFIRM" != true ]]; then
  usage 1
fi

cat <<EOF
Cleanup plan:
  Services: Backend, CA, Frontend, Relayer
  Docker containers: isego-postgres, isego-ca-postgres, isego-relayer-postgres, besu-localhost*
  Docker volumes: isego-postgres-data, ca-postgres-data, relayer-postgres-data and compose variants
  State directory: $PTI_STATE_DIR
  Besu directory: $BESU_BASE_DATA_DIR
  Log directory: $PTI_LOG_DIR
  Env files: $(if [[ "$INCLUDE_ENV" == true ]]; then printf 'generated runtime .env files will be removed'; else printf 'preserved'; fi)
  Module caches/builds: node_modules, dist, .turbo, Circuit-ZK artifacts/cache/target
EOF

info "Stopping services..."
bash "$ROOT/Backend/dev.sh" stop 2>/dev/null || true
bash "$ROOT/CA/dev.sh" stop 2>/dev/null || true
bash "$ROOT/Frontend/dev.sh" stop 2>/dev/null || true
bash "$ROOT/Blockchain/Relayer/dev.sh" stop 2>/dev/null || true
bash "$ROOT/Ceremonies/TrusteeRouter/dev.sh" stop 2>/dev/null || true
ok "Services stopped"

info "Removing PostgreSQL containers..."
for container in isego-postgres isego-ca-postgres isego-relayer-postgres; do
  if docker ps -a --format '{{.Names}}' 2>/dev/null | grep -q "^${container}$"; then
    docker rm -f "$container" >/dev/null
    info "Removed container: $container"
  fi
done
ok "PostgreSQL containers removed"

info "Removing PostgreSQL volumes..."
for volume in \
  isego-postgres-data ca-postgres-data relayer-postgres-data \
  backend_postgres_data ca_ca_postgres_data relayer_relayer_postgres_data; do
  if docker volume ls --format '{{.Name}}' 2>/dev/null | grep -q "^${volume}$"; then
    docker volume rm "$volume" >/dev/null
    info "Removed volume: $volume"
  fi
done
ok "PostgreSQL volumes removed"

info "Removing local Besu containers and state..."
besu_containers="$(docker ps -aq --filter 'name=besu-localhost' 2>/dev/null || true)"
if [[ -n "$besu_containers" ]]; then
  # shellcheck disable=SC2086
  docker rm -f $besu_containers >/dev/null 2>&1 || true
fi
rm -rf "$BESU_BASE_DATA_DIR"
ok "Local Besu removed"

info "Removing Trustee data and local state/log directories..."
rm -rf "$ROOT/Trustees/data"
rm -rf "$ROOT/Ceremonies/Trustees/data"
rm -rf "$ROOT/Ceremonies/TrusteeRouter/data"
rm -rf "$PTI_STATE_DIR"
rm -rf "$PTI_LOG_DIR"
ok "Local state removed"

if [[ "$INCLUDE_ENV" == true ]]; then
  info "Removing generated env files..."
  rm -f "$ROOT/.local/development.env"
  rm -f "$ROOT/Backend/.env"
  rm -f "$ROOT/CA/.env"
  rm -f "$ROOT/Frontend/.env"
  rm -f "$ROOT/Blockchain/Relayer/.env"
  rm -f "$ROOT/Ceremonies/TrusteeRouter/.env"
  rm -f "$ROOT/Ceremonies/Trustees/.env"
  rm -f "$ROOT/docker/.env"
  ok "Generated env files removed"
fi

info "Removing caches, dependencies and build outputs..."
rm -rf "$ROOT/.cache"

for module in \
  Backend \
  Blockchain \
  Blockchain/Relayer \
  CA \
  Ceremonies \
  Ceremonies/TrusteeRouter \
  Ceremonies/Trustees \
  Circuit-ZK \
  Circuit-ZK/crypto-core \
  Frontend \
  Shared \
  Shared/cli \
  Shared/ui; do
  rm -rf "$ROOT/$module/node_modules"
  rm -rf "$ROOT/$module/dist"
  rm -rf "$ROOT/$module/.turbo"
done

rm -rf "$ROOT/Circuit-ZK/artifacts"
rm -rf "$ROOT/Circuit-ZK/cache"
rm -rf "$ROOT/Circuit-ZK/target"
rm -rf "$ROOT/node_modules"

ok "Cleanup complete"

cat <<'EOF'
Next steps:
  npm run setup
  scripts/populate-env.sh --dry-run
  scripts/populate-env.sh --yes
  npm run pti -- config-validate --config .local/development.env
EOF

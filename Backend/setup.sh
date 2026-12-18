#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

PROJECT_NAME="Isego Backend"
NVM_VERSION="${NVM_VERSION:-v0.40.3}"
NODE_VERSION="$(tr -d '[:space:]' < .nvmrc)"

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

install_nvm() {
  if ! command -v curl >/dev/null 2>&1; then
    error "curl is not installed. Install curl and rerun this script."
    exit 1
  fi

  info "Installing nvm ${NVM_VERSION}...."
  curl -fsSL "https://raw.githubusercontent.com/nvm-sh/nvm/${NVM_VERSION}/install.sh" | bash
}

load_nvm() {
  export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"

  if [ ! -s "$NVM_DIR/nvm.sh" ]; then
    install_nvm
  fi

  # shellcheck disable=SC1090
  source "$NVM_DIR/nvm.sh" --no-use
}

use_system_node_if_compatible() {
  if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
    return 1
  fi

  local current_major
  current_major="$(node -v | sed 's/^v//' | cut -d. -f1)"

  if [ "$current_major" != "$NODE_VERSION" ]; then
    return 1
  fi

  ok "Using system Node: $(node -v)"
  ok "Using system npm: $(npm -v)"
  return 0
}

ensure_crypto_toolchain() {
  if [ "${PTI_SKIP_CRYPTO_TOOLCHAIN_SETUP:-0}" = "1" ]; then
    return 0
  fi

  if command -v wasm-pack >/dev/null 2>&1 || [ -x "$HOME/.cargo/bin/wasm-pack" ]; then
    ok "ZK toolchain available for the backend"
    return 0
  fi

  if [ -f "../Circuit-ZK/package.json" ]; then
    info "The backend requires the Circuit-ZK toolchain to build cryptographic artifacts..."
    npm --prefix ../Circuit-ZK run setup
    return 0
  fi

  warn "wasm-pack not found. Artifact preparation will fail until: npm --prefix ../Circuit-ZK run setup"
}

ensure_env_file() {
  if [ ! -f .env.example ]; then
    return 0
  fi

  if [ ! -f .env ]; then
    warn "Missing .env. Create it explicitly from .env.example and fill required values."
    return 0
  fi

  local added=0
  while IFS= read -r line; do
    case "$line" in
      '#'*|'') continue ;;
    esac
    local key
    key="${line%%=*}"
    case "$key" in
      *[!A-Za-z0-9_]*|'') continue ;;
    esac
    if ! grep -qE "^${key}=" .env 2>/dev/null; then
      warn "Missing .env key documented in .env.example: $key"
      added=$((added + 1))
    fi
  done < .env.example
}

ensure_testing_user_config() {
  local example_path="testing/example-user.example.json"
  local local_path="testing/example-user.local.json"

  if [ ! -f "$example_path" ] || [ -f "$local_path" ]; then
    return 0
  fi

  mkdir -p "$(dirname "$local_path")"
  info "Creating ${local_path} from the versioned template..."
  cp "$example_path" "$local_path"
}

report_docker_status() {
  if ! command -v docker >/dev/null 2>&1; then
    warn "Docker is not installed. A local database can be used, but automatic startup with containers will not be available."
    return 0
  fi

  if ! docker info >/dev/null 2>&1; then
    warn "Docker is installed but the daemon is not responding. The backend Docker flow will not work."
    return 0
  fi

  if ! docker compose version >/dev/null 2>&1; then
    warn "Docker Compose v2 is not available. ./dev.sh will try using docker run for PostgreSQL, but docker compose will not work."
    return 0
  fi

  ok "Docker and Docker Compose available"
}

echo "==================================="
echo "  ${PROJECT_NAME} - Setup"
echo "==================================="
echo ""

if ! use_system_node_if_compatible; then
  load_nvm

  info "Installing Node.js ${NODE_VERSION} (project target version)..."
  nvm install "${NODE_VERSION}"
  nvm alias default "${NODE_VERSION}" >/dev/null
  nvm use "${NODE_VERSION}" >/dev/null
  ok "Node active: $(node -v)"
  ok "npm active: $(npm -v)"
fi

ensure_env_file
ensure_testing_user_config
ensure_crypto_toolchain

if [ -f package-lock.json ]; then
  info "Installing project dependencies with npm ci..."
  if ! npm ci; then
    warn "npm ci failed; retrying with npm install to resync the lockfile..."
    npm install
  fi
else
  info "Installing project dependencies with npm install..."
  npm install
fi

report_docker_status

echo ""
ok "Setup complete"
echo "Next steps:"
echo "  1. Local development: ./dev.sh start"
echo "  2. Docker: docker compose up -d --build"

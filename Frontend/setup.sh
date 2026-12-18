#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

PROJECT_NAME="Isego Frontend"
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

ensure_env_file() {
  if [ ! -f .env ] && [ -f .env.example ]; then
    warn "Missing .env. Create it explicitly from .env.example and fill required values."
  fi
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

echo ""
ok "Setup complete"
echo "Next step: ./dev.sh start"

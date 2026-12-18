#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

PROJECT_NAME="Circuit-ZK"
NVM_VERSION="${NVM_VERSION:-v0.40.3}"
NODE_VERSION="$(tr -d '[:space:]' < .nvmrc 2>/dev/null || printf '%s' '22')"

info() {
  echo "[INFO] $1"
}

ok() {
  echo "[OK] $1"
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

ensure_node() {
  if use_system_node_if_compatible; then
    return 0
  fi

  load_nvm
  if ! nvm use "${NODE_VERSION}" >/dev/null 2>&1; then
    info "Installing Node.js ${NODE_VERSION}..."
    nvm install "${NODE_VERSION}"
    nvm use "${NODE_VERSION}" >/dev/null
  fi
  ok "Node active: $(node -v)"
  ok "npm active: $(npm -v)"
}

echo "==================================="
echo "  ${PROJECT_NAME} - Setup"
echo "==================================="
echo ""

ensure_node
export npm_config_cache="${npm_config_cache:-$PWD/.cache/npm}"
mkdir -p "$npm_config_cache"

info "Delegating to npm run setup..."
npm run setup -- "$@"

#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

if [ "$#" -eq 0 ]; then
  printf '[ERROR] Action is required. Usage: ./dev.sh [compile|test-rust|test-contracts|test-integration|lint-rust|audit-rust|unsafe-rust|check|status]\n' >&2
  exit 1
fi
if [ "$1" = "--help" ] || [ "$1" = "-h" ]; then
  printf 'Usage: ./dev.sh [compile|test-rust|test-contracts|test-integration|lint-rust|audit-rust|unsafe-rust|check|status]\n'
  exit 0
fi
ACTION="$1"
LOCAL_BIN_DIR="${HOME}/.local/bin"

info() {
  echo "[INFO] $1"
}

error() {
  echo "[ERROR] $1" >&2
}

configure_rust_path() {
  export PATH="$LOCAL_BIN_DIR:$HOME/.cargo/bin:$PATH"
  if [ -f "$HOME/.cargo/env" ]; then
    # shellcheck disable=SC1091
    source "$HOME/.cargo/env"
    export PATH="$LOCAL_BIN_DIR:$HOME/.cargo/bin:$PATH"
  fi
}

ensure_env() {
  configure_rust_path

  if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
    error "Node is not available. Run npm run setup first."
    exit 1
  fi

  if ! command -v cargo >/dev/null 2>&1 || ! command -v wasm-pack >/dev/null 2>&1; then
    error "Missing Rust/WASM tooling. Run npm run setup first."
    exit 1
  fi
}

require_cargo_subcommand() {
  local binary_name="$1"
  local friendly_name="$2"
  if ! command -v "$binary_name" >/dev/null 2>&1; then
    error "Missing ${friendly_name}. Run npm run setup first."
    exit 1
  fi
}

case "$ACTION" in
  compile)
    ensure_env
    npm run compile
    ;;
  test-rust)
    ensure_env
    npm run test:rust
    ;;
  test-contracts)
    ensure_env
    npm run test:contracts
    ;;
  test-integration)
    ensure_env
    npm run test:integration-api
    ;;
  lint-rust)
    ensure_env
    npm run lint:rust
    ;;
  audit-rust)
    ensure_env
    require_cargo_subcommand cargo-audit cargo-audit
    npm run audit:rust
    ;;
  unsafe-rust)
    ensure_env
    require_cargo_subcommand cargo-geiger cargo-geiger
    npm run unsafe:rust
    ;;
  check)
    ensure_env
    cargo test -p crypto-core --tests --no-run
    npm run lint:rust
    npm run test:rust
    ;;
  status)
    ensure_env
    info "Node: $(node -v)"
    info "npm: $(npm -v)"
    info "cargo: $(cargo --version)"
    info "wasm-pack: $(wasm-pack --version)"
    if command -v cargo-audit >/dev/null 2>&1; then
      info "cargo-audit: $(cargo audit --version)"
    else
      info "cargo-audit: not installed"
    fi
    if command -v cargo-geiger >/dev/null 2>&1; then
      info "cargo-geiger: $(cargo geiger --version)"
    else
      info "cargo-geiger: not installed"
    fi
    ;;
  *)
    error "Usage: ./dev.sh [compile|test-rust|test-contracts|test-integration|lint-rust|audit-rust|unsafe-rust|check|status]"
    exit 1
    ;;
esac

#!/usr/bin/env bash
# =============================================================================
# bootstrap-host.sh - Optional host bootstrap for PTI development machines
#
# Prepares a Debian/Ubuntu host with OS-level dependencies required by the
# workspace. This is not part of the product runtime.
# =============================================================================
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

DRY_RUN=false
APPLY=false
SKIP_DOCKER=false
SKIP_WIREGUARD=false
SKIP_NODE=false
SKIP_RUST=false

info() { printf '[INFO] %s\n' "$*"; }
warn() { printf '[WARN] %s\n' "$*"; }
ok() { printf '[OK] %s\n' "$*"; }
die() { printf '[ERROR] %s\n' "$*" >&2; exit 1; }

usage() {
  cat <<'USAGE'
Usage:
  scripts/bootstrap-host.sh --dry-run [--skip-docker] [--skip-wireguard] [--skip-node] [--skip-rust]
  scripts/bootstrap-host.sh --yes     [--skip-docker] [--skip-wireguard] [--skip-node] [--skip-rust]

Options:
  --dry-run          Print the exact plan. No changes are made.
  --yes              Apply the plan. Requires root or sudo.
  --skip-docker      Do not install Docker Engine or Docker Compose v2.
  --skip-wireguard   Do not install WireGuard tools.
  --skip-node        Do not install Node.js.
  --skip-rust        Do not install Rust/Circuit-ZK tooling.
  -h, --help         Show this help.

Installs:
  - Base tools: ca-certificates, curl, git, jq, openssl, xz-utils,
    build-essential, gnupg
  - Docker from Docker's official apt repository:
    docker-ce, docker-ce-cli, containerd.io, docker-buildx-plugin,
    docker-compose-plugin
  - WireGuard: wireguard-tools
  - Rust/Circuit-ZK tooling: rustup, cargo, wasm32-unknown-unknown target,
    clippy, wasm-pack, wasm-bindgen-cli

Docker note:
  - If `docker` and `docker compose` are already available, Docker is left
    untouched.
  - The script never removes existing Docker packages automatically.
  - On systemd hosts, the Docker service is enabled and started.
  - Non-root users are added to the docker group; open a new login shell before
    running Docker without sudo.
  - Development runtime images are preloaded: postgres:17-alpine.

Node.js:
  - The required major version is read from .nvmrc.
  - If node and npm already match, Node.js is left untouched.
  - Otherwise Node.js is installed from NodeSource's official apt repository.
USAGE
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --dry-run) DRY_RUN=true; shift ;;
    --yes) APPLY=true; shift ;;
    --skip-docker) SKIP_DOCKER=true; shift ;;
    --skip-wireguard) SKIP_WIREGUARD=true; shift ;;
    --skip-node) SKIP_NODE=true; shift ;;
    --skip-rust) SKIP_RUST=true; shift ;;
    -h|--help) usage; exit 0 ;;
    *) die "Unknown option: $1. Run with --help." ;;
  esac
done

[[ "$DRY_RUN" == true && "$APPLY" == true ]] && die "Use either --dry-run or --yes, not both."
if [[ "$DRY_RUN" != true && "$APPLY" != true ]]; then
  usage
  die "Refusing to modify the host without --yes. Use --dry-run to preview."
fi

[[ -r /etc/os-release ]] || die "Cannot read /etc/os-release."
# shellcheck disable=SC1091
source /etc/os-release

case " ${ID:-} ${ID_LIKE:-} " in
  *' debian '*|*' ubuntu '*) ;;
  *) die "Unsupported OS: ${PRETTY_NAME:-unknown}. Debian/Ubuntu is required." ;;
esac

SUDO=()
if [[ "$(id -u)" -ne 0 ]]; then
  if [[ "$APPLY" == true ]]; then
    command -v sudo >/dev/null 2>&1 || die "sudo is required when not running as root."
  fi
  SUDO=(sudo)
fi

NODE_MAJOR="22"
if [[ -r .nvmrc ]]; then
  NODE_MAJOR="$(tr -d '[:space:]' < .nvmrc)"
fi

run() {
  if [[ "$DRY_RUN" == true ]]; then
    printf '  $'
    printf ' %q' "$@"
    printf '\n'
    return 0
  fi

  "$@"
}

run_shell() {
  local command="$1"
  if [[ "$DRY_RUN" == true ]]; then
    printf '  $ %s\n' "$command"
    return 0
  fi

  bash -lc "$command"
}

print_header() {
  cat <<EOF
===================================
  PTI Project - Host Bootstrap
===================================
System: ${PRETTY_NAME:-Debian/Ubuntu}
Mode:   $([[ "$DRY_RUN" == true ]] && printf 'dry-run (no changes)' || printf 'apply (--yes)')
EOF
}

apt_install() {
  local packages=("$@")
  [[ "${#packages[@]}" -gt 0 ]] || return 0
  run "${SUDO[@]}" apt-get install -y --no-install-recommends "${packages[@]}"
}

apt_install_missing() {
  local candidates=("$@")
  local missing=()
  local package=""

  for package in "${candidates[@]}"; do
    if ! dpkg-query -W -f='${Status}' "$package" 2>/dev/null | grep -q '^install ok installed$'; then
      missing+=("$package")
    fi
  done

  if [[ "${#missing[@]}" -eq 0 ]]; then
    ok "Packages already installed: ${candidates[*]}"
    return 0
  fi

  apt_install "${missing[@]}"
}

docker_stack_available() {
  command -v docker >/dev/null 2>&1 || return 1
  docker --version >/dev/null 2>&1 || return 1
  docker compose version >/dev/null 2>&1 || return 1
}

ensure_docker_runtime_ready() {
  command -v docker >/dev/null 2>&1 || return 0

  if command -v systemctl >/dev/null 2>&1; then
    info "Ensuring Docker service is enabled and running..."
    run "${SUDO[@]}" systemctl enable --now docker
  else
    warn "systemctl not found; start the Docker daemon with your host service manager."
  fi

  local docker_user="${SUDO_USER:-}"
  if [[ -z "$docker_user" && "$(id -u)" -ne 0 ]]; then
    docker_user="$(id -un)"
  fi

  if [[ -n "$docker_user" ]] && ! id -nG "$docker_user" | tr ' ' '\n' | grep -qx docker; then
    info "Adding $docker_user to docker group..."
    run "${SUDO[@]}" groupadd -f docker
    run "${SUDO[@]}" usermod -aG docker "$docker_user"
    warn "Open a new login shell before running Docker as $docker_user."
  fi
}

preload_docker_images() {
  local images=(postgres:17-alpine)

  if [[ "$DRY_RUN" == true ]]; then
    for image in "${images[@]}"; do
      printf '  $ docker image inspect %q >/dev/null 2>&1 || docker pull %q\n' "$image" "$image"
    done
    return 0
  fi

  if ! docker info >/dev/null 2>&1; then
    warn "Docker daemon is not reachable by the current shell; skipping image preload. Open a new login shell and rerun scripts/bootstrap-host.sh --yes."
    return 0
  fi

  for image in "${images[@]}"; do
    if docker image inspect "$image" >/dev/null 2>&1; then
      ok "Docker image already available: $image"
      continue
    fi

    info "Pulling Docker image: $image"
    run docker pull "$image"
  done
}

warn_docker_conflicts() {
  local package=""
  local conflicts=()

  for package in docker-compose-v2 docker-compose docker.io; do
    if dpkg-query -W -f='${Status}' "$package" 2>/dev/null | grep -q '^install ok installed$'; then
      conflicts+=("$package")
    fi
  done

  if [[ "${#conflicts[@]}" -gt 0 ]]; then
    warn "Existing Docker-related packages detected: ${conflicts[*]}"
    warn "If Docker official packages fail to install due to file conflicts, resolve the package conflict manually and rerun this script."
  fi
}

docker_repo_id() {
  case " ${ID:-} ${ID_LIKE:-} " in
    *' ubuntu '*) printf 'ubuntu' ;;
    *' debian '*) printf 'debian' ;;
    *) return 1 ;;
  esac
}

docker_repo_suite() {
  printf '%s' "${UBUNTU_CODENAME:-${VERSION_CODENAME:-}}"
}

docker_repo_arch() {
  dpkg --print-architecture
}

write_docker_sources() {
  local distro="$1"
  local suite="$2"
  local arch="$3"
  local target="/etc/apt/sources.list.d/docker.sources"

  if [[ "$DRY_RUN" == true ]]; then
    cat <<EOF
  $ sudo tee $target >/dev/null <<'DOCKER_SOURCES'
Types: deb
URIs: https://download.docker.com/linux/$distro
Suites: $suite
Components: stable
Architectures: $arch
Signed-By: /etc/apt/keyrings/docker.asc
DOCKER_SOURCES
EOF
    return 0
  fi

  "${SUDO[@]}" tee "$target" >/dev/null <<EOF
Types: deb
URIs: https://download.docker.com/linux/$distro
Suites: $suite
Components: stable
Architectures: $arch
Signed-By: /etc/apt/keyrings/docker.asc
EOF
}

install_docker_official_repo() {
  local distro suite arch
  distro="$(docker_repo_id)"
  suite="$(docker_repo_suite)"
  arch="$(docker_repo_arch)"

  [[ -n "$suite" ]] || die "Cannot determine Docker apt suite from /etc/os-release."

  info "Configuring Docker's official apt repository..."
  run "${SUDO[@]}" install -m 0755 -d /etc/apt/keyrings
  run "${SUDO[@]}" curl -fsSL "https://download.docker.com/linux/${distro}/gpg" -o /etc/apt/keyrings/docker.asc
  run "${SUDO[@]}" chmod a+r /etc/apt/keyrings/docker.asc
  write_docker_sources "$distro" "$suite" "$arch"
  run "${SUDO[@]}" apt-get update -qq
}

write_nodesource_list() {
  local required="$1"
  local target="/etc/apt/sources.list.d/nodesource.list"

  if [[ "$DRY_RUN" == true ]]; then
    cat <<EOF
  $ sudo tee $target >/dev/null <<'NODESOURCE_LIST'
deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_${required}.x nodistro main
NODESOURCE_LIST
EOF
    return 0
  fi

  "${SUDO[@]}" tee "$target" >/dev/null <<EOF
deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_${required}.x nodistro main
EOF
}

install_nodesource_repo() {
  local required="$1"

  info "Configuring NodeSource apt repository for Node.js ${required}.x..."
  run "${SUDO[@]}" install -m 0755 -d /etc/apt/keyrings
  run "${SUDO[@]}" rm -f /etc/apt/keyrings/nodesource.gpg

  if [[ "$DRY_RUN" == true ]]; then
    printf '  $ curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key | sudo gpg --dearmor -o /etc/apt/keyrings/nodesource.gpg\n'
  else
    curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key \
      | "${SUDO[@]}" gpg --dearmor -o /etc/apt/keyrings/nodesource.gpg
  fi

  write_nodesource_list "$required"
  run "${SUDO[@]}" apt-get update -qq
}

source_node_managers() {
  local required="$1"
  local nvm_dir="${NVM_DIR:-$HOME/.nvm}"

  if [[ -s "$nvm_dir/nvm.sh" ]]; then
    # shellcheck disable=SC1090
    source "$nvm_dir/nvm.sh"
    nvm use --silent "$required" >/dev/null 2>&1 || true
  fi

  if command -v fnm >/dev/null 2>&1; then
    eval "$(fnm env --shell bash)" >/dev/null 2>&1 || true
    fnm use "$required" >/dev/null 2>&1 || true
  fi

  if [[ -s "$HOME/.asdf/asdf.sh" ]]; then
    # shellcheck disable=SC1091
    source "$HOME/.asdf/asdf.sh"
  fi
}

node_matches_required() {
  local required="$1"
  local current=""
  command -v node >/dev/null 2>&1 || return 1
  current="$(node -p 'process.versions.node.split(`.`)[0]' 2>/dev/null || true)"
  [[ "$current" == "$required" ]]
}

ensure_node_runtime() {
  local required="$1"

  info "Checking Node.js ${required} from .nvmrc..."
  source_node_managers "$required"

  if node_matches_required "$required" && command -v npm >/dev/null 2>&1; then
    ok "Node $(node --version) and npm $(npm --version) are available."
    return 0
  fi

  if [[ "$DRY_RUN" == true ]]; then
    install_nodesource_repo "$required"
    run "${SUDO[@]}" apt-get install -y --no-install-recommends nodejs
    return 0
  fi

  install_nodesource_repo "$required"
  info "Installing Node.js ${required}.x..."
  apt_install nodejs

  source_node_managers "$required"
  if node_matches_required "$required" && command -v npm >/dev/null 2>&1; then
    ok "Node $(node --version) and npm $(npm --version) are available."
  else
    warn "Node/npm are still unavailable in this process after installing nodejs. Open a new shell or check PATH."
  fi
}

source_rust_env() {
  if [[ -s "$HOME/.cargo/env" ]]; then
    # shellcheck disable=SC1091
    source "$HOME/.cargo/env"
  fi

  export PATH="$HOME/.cargo/bin:$PATH"
}

ensure_rustup() {
  source_rust_env
  if command -v rustup >/dev/null 2>&1 && command -v cargo >/dev/null 2>&1; then
    ok "Rust $(rustc --version 2>/dev/null || printf 'available')"
    ok "Cargo $(cargo --version 2>/dev/null || printf 'available')"
    return 0
  fi

  info "Installing Rust toolchain with rustup..."
  run_shell "curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal --default-toolchain stable"
  source_rust_env
}

rust_target_installed() {
  local target="$1"
  command -v rustup >/dev/null 2>&1 || return 1
  rustup target list --installed 2>/dev/null | grep -qx "$target"
}

rust_component_installed() {
  local component="$1"
  command -v rustup >/dev/null 2>&1 || return 1
  rustup component list --installed 2>/dev/null | grep -qx "$component"
}

ensure_rust_target() {
  local target="$1"
  if rust_target_installed "$target"; then
    ok "Rust target already installed: $target"
    return 0
  fi

  info "Installing Rust target: $target"
  run rustup target add "$target"
}

ensure_rust_component() {
  local component="$1"
  if rust_component_installed "$component"; then
    ok "Rust component already installed: $component"
    return 0
  fi

  info "Installing Rust component: $component"
  run rustup component add "$component"
}

ensure_cargo_binary() {
  local binary="$1"
  shift

  source_rust_env
  if command -v "$binary" >/dev/null 2>&1; then
    ok "$binary already available"
    return 0
  fi

  info "Installing $binary with cargo..."
  run cargo install "$@" --locked
}

ensure_rust_tooling() {
  ensure_rustup
  source_rust_env
  ensure_rust_target wasm32-unknown-unknown
  ensure_rust_component clippy
  ensure_cargo_binary wasm-pack wasm-pack
  ensure_cargo_binary wasm-bindgen wasm-bindgen-cli
}

print_header

BASE_PACKAGES=(ca-certificates curl git jq openssl xz-utils build-essential gnupg)

info "Updating apt package index..."
run "${SUDO[@]}" apt-get update -qq

info "Ensuring base packages are installed..."
apt_install_missing "${BASE_PACKAGES[@]}"

if [[ "$SKIP_DOCKER" != true ]]; then
  if docker_stack_available; then
    ok "Docker and Docker Compose v2 are already available."
  else
    warn_docker_conflicts
    install_docker_official_repo
    info "Ensuring Docker Engine and Docker Compose v2 are installed..."
    apt_install_missing docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
  fi
  ensure_docker_runtime_ready
  preload_docker_images
fi

if [[ "$SKIP_WIREGUARD" != true ]]; then
  info "Ensuring WireGuard tools are installed..."
  apt_install_missing wireguard-tools
fi

if [[ "$SKIP_NODE" != true ]]; then
  ensure_node_runtime "$NODE_MAJOR"
fi

if [[ "$SKIP_RUST" != true ]]; then
  ensure_rust_tooling
fi

cat <<'NEXT'

Next steps:
  npm run pti -- doctor
  npm run setup
  npm run pti -- demo localhost doctor
NEXT

if [[ "$DRY_RUN" == true ]]; then
  ok "Dry run complete. No changes were made."
else
  ok "Host bootstrap complete."
fi

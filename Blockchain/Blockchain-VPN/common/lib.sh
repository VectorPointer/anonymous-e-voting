#!/usr/bin/env bash
# =============================================================================
# Blockchain-VPN — shared helper library
#
# Single source of truth for logging, validation, Docker/Besu/WireGuard
# helpers, and signature verification used by all Blockchain-VPN scripts.
# External and ISEGO scripts source this file; they must not duplicate any
# of the functions defined here.
# =============================================================================
set -euo pipefail

LIB_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MVP_DIR="$(cd "$LIB_DIR/.." && pwd)"

# shellcheck source=config.sh
source "$MVP_DIR/common/config.sh"

# ── Logging ───────────────────────────────────────────────────────────────────
log_info()  { echo "[INFO]  $(date +%H:%M:%S) $*"; }
log_warn()  { echo "[WARN]  $(date +%H:%M:%S) $*" >&2; }
log_error() { echo "[ERROR] $(date +%H:%M:%S) $*" >&2; }
die()       { log_error "$@"; exit 1; }

# ── Tool prerequisites ────────────────────────────────────────────────────────
_install_hint() {
  case "$1" in
    docker)    echo "Install Docker Engine: https://docs.docker.com/engine/install/" ;;
    jq)        echo "sudo apt install -y jq" ;;
    openssl)   echo "sudo apt install -y openssl" ;;
    sha256sum) echo "sudo apt install -y coreutils" ;;
    wg)        echo "sudo apt install -y wireguard-tools" ;;
    *)         echo "Install '$1' using your system package manager." ;;
  esac
}

require_command() {
  local cmd="$1"
  command -v "$cmd" >/dev/null 2>&1 && return 0
  die "Required tool not found: $cmd
       → $(_install_hint "$cmd")"
}

require_file() { [[ -f "$1" ]] || die "Required file not found: $1"; }
require_dir()  { [[ -d "$1" ]] || die "Required directory not found: $1"; }

require_docker_running() {
  docker info >/dev/null 2>&1 \
    || die "Docker is not running.
       → Start it with: sudo systemctl start docker"
}

require_base_tools() {
  require_command docker
  require_command jq
  require_command openssl
  require_command sha256sum
  require_docker_running
}

require_wg_tools() {
  require_command wg
}

# ── Input validation ──────────────────────────────────────────────────────────
require_valid_role() {
  local label="$1" value="$2"
  [[ "$value" =~ ^[a-zA-Z0-9_-]+$ ]] \
    || die "$label must contain only letters, digits, hyphens and underscores (got: $value)"
}

# ── LOCALHOST_MODE (internal development only) ────────────────────────────────
localhost_mode_enabled() {
  case "${PTI_MODE:-}" in development-local) return 0 ;; esac
  case "${LOCALHOST_MODE:-}" in 1|true|TRUE|yes|YES) return 0 ;; *) return 1 ;; esac
}

k8s_not_supported() {
  die "Kubernetes runtime is not supported in P22.1. Use Docker/runtime host mode for this release."
}

# ── Docker helpers ─────────────────────────────────────────────────────────────
besu_docker_run() {
  local extra_args=()
  [[ -n "${BESU_DOCKER_MEMORY_LIMIT:-}" ]] && extra_args+=(--memory "$BESU_DOCKER_MEMORY_LIMIT")
  [[ -n "${BESU_DOCKER_MEMORY_SWAP_LIMIT:-}" ]] && extra_args+=(--memory-swap "$BESU_DOCKER_MEMORY_SWAP_LIMIT")
  [[ -n "${BESU_DOCKER_PIDS_LIMIT:-}" ]] && extra_args+=(--pids-limit "$BESU_DOCKER_PIDS_LIMIT")

  docker run --user "$BESU_DOCKER_USER" \
    --log-driver json-file \
    --log-opt max-size="${DOCKER_LOG_MAX_SIZE}" \
    --log-opt max-file="${DOCKER_LOG_MAX_FILE}" \
    "${extra_args[@]}" \
    "$@"
}

is_container_running() {
  docker inspect -f '{{.State.Running}}' "$1" 2>/dev/null | grep -q true
}

stop_container_safe() {
  local name="$1"
  if docker inspect "$name" &>/dev/null; then
    log_info "Stopping container $name ..."
    docker stop "$name" 2>/dev/null || true
    docker rm   "$name" 2>/dev/null || true
    log_info "Container $name removed."
  else
    log_info "Container $name does not exist — nothing to stop."
  fi
}

# ── Naming conventions ─────────────────────────────────────────────────────────
container_name() { echo "besu-$1-$2"; }
election_dir()   { echo "${BASE_DATA_DIR}/chains/$1"; }
node_data_dir()  { echo "$(election_dir "$1")/$2"; }

# ── WireGuard key helpers ─────────────────────────────────────────────────────
generate_wg_keys() {
  local output_dir="$1"
  mkdir -p "$output_dir"
  wg genkey | tee "$output_dir/privatekey" | wg pubkey > "$output_dir/publickey"
  chmod 600 "$output_dir/privatekey"
  log_info "WireGuard keys generated in $output_dir"
}

generate_localhost_wg_keys() {
  local output_dir="$1"
  mkdir -p "$output_dir"
  openssl rand -base64 32 > "$output_dir/privatekey"
  openssl rand -base64 32 > "$output_dir/publickey"
  : > "$output_dir/LOCALHOST_PLACEHOLDER"
  chmod 600 "$output_dir/privatekey"
  log_warn "LOCALHOST_MODE: placeholder WireGuard keys written to $output_dir"
}

ensure_real_wg_keys() {
  local output_dir="$1"
  [[ ! -f "$output_dir/LOCALHOST_PLACEHOLDER" ]] \
    || die "$output_dir contains placeholder keys from LOCALHOST_MODE.
       Re-run bootstrap without LOCALHOST_MODE or use a different BASE_DATA_DIR."
}

validate_wg_ip() {
  local ip="$1" label="$2"
  [[ -n "$ip" ]] || die "$label: empty WireGuard IP"
  [[ "$ip" =~ ^[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}$ ]] \
    || die "$label: invalid WireGuard IP format (got: $ip)"
}

validate_wg_endpoint() {
  local endpoint="$1" label="$2"
  [[ -n "$endpoint" ]] || die "$label: empty WireGuard endpoint"
  local host port
  host="${endpoint%:*}"
  port="${endpoint##*:}"
  [[ -n "$host" ]] || die "$label: empty host in endpoint (got: $endpoint)"
  [[ "$port" =~ ^[0-9]+$ && "$port" -ge 1 && "$port" -le 65535 ]] \
    || die "$label: invalid port in endpoint (got: $endpoint)"
}

assert_not_localhost_mode_in_production() {
  if localhost_mode_enabled; then
    if [[ "${PRODUCTION_MODE:-}" == "true" ]]; then
      die "LOCALHOST_MODE is active but PRODUCTION_MODE=true. Do not start production with placeholder keys."
    fi
    log_warn "LOCALHOST_MODE active: development only. Do not use in production."
  fi
}

validate_static_nodes_wg_ips() {
  local json_file="$1" wg_subnet="$2"
  local wg_prefix ip
  wg_prefix="${wg_subnet%.*}."
  while IFS= read -r ip; do
    [[ "$ip" == "$wg_prefix"* ]] \
      || die "static-nodes.json contains an IP outside the WireGuard subnet ($wg_subnet): $ip
       All enodes must use WireGuard IPs. Check prepare-election.sh."
  done < <(jq -r '.[] | capture("@(?P<ip>[^:]+):") | .ip' "$json_file" 2>/dev/null)
}

# ── Besu key generation ────────────────────────────────────────────────────────
besu_key_material_complete() {
  [[ -f "$1/key" && -f "$1/key.pub" && -f "$1/address" ]]
}

generate_besu_key() {
  local output_dir="$1"
  mkdir -p "$output_dir"
  log_info "Generating Besu validator key in $output_dir ..."

  [[ -f "$output_dir/key" ]] || openssl rand -hex 32 > "$output_dir/key"

  besu_docker_run --rm \
    -v "$output_dir:/opt/besu/data" "$BESU_IMAGE" \
    public-key export \
    --node-private-key-file=/opt/besu/data/key \
    --to=/opt/besu/data/key.pub >/dev/null

  besu_docker_run --rm \
    -v "$output_dir:/opt/besu/data" "$BESU_IMAGE" \
    public-key export-address \
    --node-private-key-file=/opt/besu/data/key \
    --to=/opt/besu/data/address >/dev/null

  require_file "$output_dir/key"
  require_file "$output_dir/key.pub"
  require_file "$output_dir/address"
  chmod 600 "$output_dir/key"
  chmod 644 "$output_dir/key.pub" "$output_dir/address"

  log_info "  Public key : $(cat "$output_dir/key.pub")"
  log_info "  Address    : $(cat "$output_dir/address")"
}

# ── Signature helpers ──────────────────────────────────────────────────────────
sign_file() {
  openssl dgst -sha256 -sign "$1" -out "$3" "$2"
}

verify_signature() {
  openssl dgst -sha256 -verify "$1" -signature "$3" "$2" >/dev/null 2>&1
}

# ── JSON helpers ───────────────────────────────────────────────────────────────
json_field() {
  local file="$1" field="$2"
  [[ "$field" == .* ]] && jq -r "$field" "$file" || jq -r ".$field" "$file"
}

# ── Hash helpers ───────────────────────────────────────────────────────────────
file_sha256()  { sha256sum "$1" | awk '{print $1}'; }
short_hash()   { printf '%s' "$1" | sha256sum | cut -c1-8; }

# ── Besu image management ──────────────────────────────────────────────────────
_besu_image_uses_mutable_tag() {
  local tag="${BESU_IMAGE##*:}"
  case "$tag" in latest|develop|develop-*) return 0 ;; *) return 1 ;; esac
}

ensure_besu_image() {
  if _besu_image_uses_mutable_tag || ! docker image inspect "$BESU_IMAGE" &>/dev/null; then
    log_info "Pulling Besu image $BESU_IMAGE ..."
    docker pull "$BESU_IMAGE"
  fi
}

# ── QBFT extraData ─────────────────────────────────────────────────────────────
generate_qbft_extra_data() {
  besu_docker_run --rm \
    -v "$(dirname "$1"):/work" "$BESU_IMAGE" \
    rlp encode --type=QBFT_EXTRA_DATA --from="/work/$(basename "$1")" 2>/dev/null
}

# ── Kubernetes naming helpers (ISEGO-internal) ─────────────────────────────────
sanitize_dns_label() {
  local value="$1"
  value="$(printf '%s' "$value" | tr '[:upper:]' '[:lower:]' | sed 's/[^a-z0-9-]/-/g; s/--*/-/g; s/^-//; s/-$//')"
  [[ -n "$value" ]] || value="x"
  printf '%s\n' "$value"
}

k8s_election_token() {
  local raw="$1" safe
  safe="$(sanitize_dns_label "$raw")"
  if [[ ${#safe} -le 24 ]]; then printf '%s\n' "$safe"
  else printf '%s-%s\n' "${safe:0:24}" "$(short_hash "$raw")"
  fi
}

besu_k8s_resource_name() {
  printf 'besu-%s-%s\n' "$(sanitize_dns_label "$2")" "$(k8s_election_token "$1")"
}

# ── Display helper ─────────────────────────────────────────────────────────────
print_box() {
  local title="$1"; shift
  echo
  echo "============================================================================"
  printf '  %s\n' "$title"
  echo "----------------------------------------------------------------------------"
  for line in "$@"; do printf '  %s\n' "$line"; done
  echo "============================================================================"
  echo
}

#!/usr/bin/env bash
# =============================================================================
# config.sh - P22.1 explicit configuration loader
# =============================================================================
set -euo pipefail

config_error() {
  if declare -F log_error >/dev/null 2>&1; then
    log_error "$@"
  else
    printf '[ERROR] %s\n' "$*" >&2
  fi
}

config_die() {
  config_error "$@"
  exit 1
}

load_config_file() {
  local path="${1:-}"
  [[ -n "$path" ]] || config_die "--config <file> is required. Run with --help."
  [[ -f "$path" ]] || config_die "Config file not found: $path"
  [[ -r "$path" ]] || config_die "Config file is not readable: $path"

  set -a
  # shellcheck disable=SC1090
  source "$path"
  set +a
  export PTI_CONFIG_FILE="$path"
}

require_not_placeholder() {
  local name="$1" value="${2:-}"
  local lowered
  [[ -n "$value" ]] || config_die "$name is required and cannot be empty."
  lowered="$(printf '%s' "$value" | tr '[:upper:]' '[:lower:]')"
  case "$lowered" in
    replace_me|replace-me|changeme|change-me|todo|tbd|example|example.com|your-*|'<replace_me>'|'<changeme>'|'<todo>')
      config_die "$name contains a placeholder value. Set it explicitly in ${PTI_CONFIG_FILE:-the config file}."
      ;;
  esac
  if [[ "$lowered" == *replace_me* || "$lowered" == *changeme* || "$lowered" == *todo* ]]; then
    config_die "$name contains a placeholder value. Set it explicitly in ${PTI_CONFIG_FILE:-the config file}."
  fi
}

require_config_var() {
  local name="$1"
  [[ -n "${!name+x}" ]] || config_die "Missing required config key: $name"
  require_not_placeholder "$name" "${!name}"
}

require_config_file() {
  local path="$1"
  [[ -f "$path" ]] || config_die "Required file not found: $path"
}

require_config_dir() {
  local path="$1"
  [[ -d "$path" ]] || config_die "Required directory not found: $path"
}

require_positive_int() {
  local name="$1" value="$2"
  [[ "$value" =~ ^[0-9]+$ && "$value" -ge 1 ]] || config_die "$name must be a positive integer (got: $value)"
}

require_url() {
  local name="$1" value="$2"
  [[ "$value" =~ ^https?:// ]] || config_die "$name must be an http(s):// URL (got: $value)"
}

require_https_url_for_production() {
  local name="$1" value="$2"
  if [[ "${PTI_MODE:-}" == production-* ]]; then
    [[ "$value" =~ ^https:// ]] || config_die "$name must use https:// when PTI_MODE=${PTI_MODE} (got: $value)"
  fi
}

require_ws_url() {
  local name="$1" value="$2"
  [[ "$value" =~ ^wss?:// ]] || config_die "$name must be a ws(s):// URL (got: $value)"
}

redact_secret() {
  local name="$1" value="${2:-}"
  case "$name" in
    *KEY*|*SECRET*|*TOKEN*|*PASSWORD*|*PRIVATE*) printf '<redacted>' ;;
    *) printf '%s' "$value" ;;
  esac
}

print_execution_plan() {
  local title="$1"
  shift
  printf '\n============================================================================\n'
  printf '  %s\n' "$title"
  printf '----------------------------------------------------------------------------\n'
  local item key value
  for item in "$@"; do
    key="${item%%=*}"
    value="${item#*=}"
    printf '  %s=%s\n' "$key" "$(redact_secret "$key" "$value")"
  done
  printf '============================================================================\n\n'
}

require_config_values() {
  local name
  for name in "$@"; do
    require_config_var "$name"
  done
}

configure_blockchain_vpn_from_config() {
  require_config_values \
    PTI_MODE PTI_STATE_DIR PTI_LOG_DIR \
    BESU_IMAGE BESU_DOCKER_USER BESU_BASE_DATA_DIR BESU_RPC_HTTP_PORT BESU_LOG_LEVEL \
    DOCKER_LOG_MAX_SIZE DOCKER_LOG_MAX_FILE \
    WIREGUARD_INTERFACE WIREGUARD_PORT WIREGUARD_SUBNET WIREGUARD_CIDR_PREFIX WIREGUARD_KEEPALIVE

  require_positive_int BESU_RPC_HTTP_PORT "$BESU_RPC_HTTP_PORT"
  require_positive_int WIREGUARD_PORT "$WIREGUARD_PORT"
  require_positive_int WIREGUARD_CIDR_PREFIX "$WIREGUARD_CIDR_PREFIX"
  require_positive_int WIREGUARD_KEEPALIVE "$WIREGUARD_KEEPALIVE"
  require_positive_int DOCKER_LOG_MAX_FILE "$DOCKER_LOG_MAX_FILE"

  export BASE_DATA_DIR="$BESU_BASE_DATA_DIR"
  export RPC_HTTP_PORT="$BESU_RPC_HTTP_PORT"
  export WG_INTERFACE="$WIREGUARD_INTERFACE"
  export WG_PORT="$WIREGUARD_PORT"
  export WG_SUBNET="$WIREGUARD_SUBNET"
  export WG_CIDR_PREFIX="$WIREGUARD_CIDR_PREFIX"
  export WG_KEEPALIVE="$WIREGUARD_KEEPALIVE"
}

load_blockchain_vpn_config() {
  load_config_file "$1"
  configure_blockchain_vpn_from_config
}

configure_besu_network_config() {
  require_config_values \
    RPC_P2P_PORT VALIDATOR_ISEGO1_P2P_PORT VALIDATOR_ISEGO2_P2P_PORT \
    VALIDATOR_EMPRESA_P2P_PORT VALIDATOR_AUDITORA_P2P_PORT \
    QBFT_BLOCK_PERIOD_SECONDS QBFT_EPOCH_LENGTH QBFT_REQUEST_TIMEOUT_SECONDS DEFAULT_GAS_LIMIT MIN_GAS_PRICE
  [[ -n "${QBFT_EMPTY_BLOCK_PERIOD_SECONDS+x}" ]] || config_die "Missing required config key: QBFT_EMPTY_BLOCK_PERIOD_SECONDS"

  require_positive_int RPC_P2P_PORT "$RPC_P2P_PORT"
  require_positive_int VALIDATOR_ISEGO1_P2P_PORT "$VALIDATOR_ISEGO1_P2P_PORT"
  require_positive_int VALIDATOR_ISEGO2_P2P_PORT "$VALIDATOR_ISEGO2_P2P_PORT"
  require_positive_int VALIDATOR_EMPRESA_P2P_PORT "$VALIDATOR_EMPRESA_P2P_PORT"
  require_positive_int VALIDATOR_AUDITORA_P2P_PORT "$VALIDATOR_AUDITORA_P2P_PORT"
  require_positive_int QBFT_BLOCK_PERIOD_SECONDS "$QBFT_BLOCK_PERIOD_SECONDS"
  require_positive_int QBFT_EPOCH_LENGTH "$QBFT_EPOCH_LENGTH"
  require_positive_int QBFT_REQUEST_TIMEOUT_SECONDS "$QBFT_REQUEST_TIMEOUT_SECONDS"
  require_positive_int MIN_GAS_PRICE "$MIN_GAS_PRICE"
}

load_besu_network_config() {
  load_blockchain_vpn_config "$1"
  configure_besu_network_config
}

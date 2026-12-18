#!/usr/bin/env bash
# =============================================================================
# config.sh - P22.1 explicit configuration loader for ceremony scripts
# =============================================================================
set -euo pipefail

CEREMONIES_CONFIG_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=../../Blockchain/Blockchain-VPN/common/config.sh
source "$CEREMONIES_CONFIG_DIR/../../Blockchain/Blockchain-VPN/common/config.sh"

load_ceremony_config() {
  load_config_file "$1"
  require_config_values PTI_MODE PTI_STATE_DIR PTI_LOG_DIR BACKEND_BASE_URL TRUSTEE_DATA_DIR
  require_url BACKEND_BASE_URL "$BACKEND_BASE_URL"
  require_https_url_for_production BACKEND_BASE_URL "$BACKEND_BASE_URL"
  export DATA_DIR="$TRUSTEE_DATA_DIR"
}

load_isego_ceremony_config() {
  load_ceremony_config "$1"
  require_config_values TRUSTEE_ROUTER_PUBLIC_HOST TRUSTEE_ROUTER_ADMIN_HOST TRUSTEE_ROUTER_HTTP_PORT TRUSTEE_ROUTER_WS_PORT
  require_positive_int TRUSTEE_ROUTER_HTTP_PORT "$TRUSTEE_ROUTER_HTTP_PORT"
  require_positive_int TRUSTEE_ROUTER_WS_PORT "$TRUSTEE_ROUTER_WS_PORT"
  export ROUTER_PUBLIC_HOST="$TRUSTEE_ROUTER_PUBLIC_HOST"
  export ROUTER_ADMIN_HOST="$TRUSTEE_ROUTER_ADMIN_HOST"
  export ROUTER_HTTP_PORT="$TRUSTEE_ROUTER_HTTP_PORT"
  export ROUTER_WS_PORT="$TRUSTEE_ROUTER_WS_PORT"
}

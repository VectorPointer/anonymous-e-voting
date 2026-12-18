#!/usr/bin/env bash
# ============================================================================
# init-isego.sh - One-time ISEGO bootstrap
# ============================================================================
# Usage:
#   ./isego/init-isego.sh --config <file> [--wg-ip <ip>] [--wg-endpoint <host:port>]
#
# What this script does:
#   1. Generates WireGuard, Besu and signing keys.
#   2. Writes ISEGO node-registration.json.
#   3. Leaves existing complete key material untouched.
#
# Safety:
#   - Private keys are generated locally and are never printed.
#   - Existing complete key material is not overwritten.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "$SCRIPT_DIR/../common/lib.sh"

CONFIG_FILE=""
WG_IP_ARG=""
WG_ENDPOINT_ARG=""

show_help() {
  cat <<'HELP'
Usage: init-isego.sh --config <file> [--wg-ip <IP>] [--wg-endpoint <HOST:PORT>]

One-time ISEGO bootstrap. Generates WireGuard, Besu and RSA signing keys.

Required:
  --config <file>  Explicit P22.1 configuration file.

Optional overrides:
  --wg-endpoint    Public WireGuard endpoint (e.g. 203.0.113.1:51820).
                   If omitted, ISEGO_WG_ENDPOINT is read from config.
  --wg-ip          ISEGO WireGuard VPN IP. If omitted, ISEGO_WG_IP is read from config.
  --help           Show this help.

Config keys used:
  BESU_*, WIREGUARD_*, ISEGO_WG_IP, ISEGO_WG_ENDPOINT, PTI_MODE.

Exit codes:
  0 on success; non-zero on validation, tool or generation failure.
HELP
  exit 0
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --config)      CONFIG_FILE="$2";     shift 2 ;;
    --wg-ip)       WG_IP_ARG="$2";       shift 2 ;;
    --wg-endpoint) WG_ENDPOINT_ARG="$2";  shift 2 ;;
    --help|-h)     show_help ;;
    *) die "Unknown option: $1. Run with --help." ;;
  esac
done

[[ -n "$CONFIG_FILE" ]] || die "--config <file> is required. Run with --help."
load_besu_network_config "$CONFIG_FILE"
require_config_var ISEGO_WG_IP
require_config_var ISEGO_WG_ENDPOINT

if [[ -z "$WG_IP_ARG" ]]; then WG_IP_ARG="$ISEGO_WG_IP"; fi
if [[ -z "$WG_ENDPOINT_ARG" ]]; then WG_ENDPOINT_ARG="$ISEGO_WG_ENDPOINT"; fi

validate_wg_ip "$WG_IP_ARG" "ISEGO WireGuard IP"
validate_wg_endpoint "$WG_ENDPOINT_ARG" "ISEGO WireGuard endpoint"

# ========================== Prerequisitos ===================================
require_base_tools
if localhost_mode_enabled; then
  log_warn "Development-local mode active: real WireGuard tool validation is skipped."
else
  require_wg_tools
fi
ensure_besu_image

# ========================== Directorio base =================================
ISEGO_DIR="${BASE_DATA_DIR}/isego"
mkdir -p "$ISEGO_DIR"

# ========================== WireGuard keys ===================================
WG_KEY_DIR="${ISEGO_DIR}/wireguard"
if [[ -f "$WG_KEY_DIR/privatekey" && -f "$WG_KEY_DIR/publickey" ]]; then
  if ! localhost_mode_enabled; then
    ensure_real_wg_keys "$WG_KEY_DIR"
  fi
  log_info "WireGuard keys already exist in $WG_KEY_DIR; generation skipped."
else
  if localhost_mode_enabled; then
    generate_localhost_wg_keys "$WG_KEY_DIR"
  else
    mkdir -p "$WG_KEY_DIR"
    wg genkey | tee "$WG_KEY_DIR/privatekey" | wg pubkey > "$WG_KEY_DIR/publickey"
    chmod 600 "$WG_KEY_DIR/privatekey"
    log_info "WireGuard keys generated in $WG_KEY_DIR"
  fi
fi

WG_PUB=$(cat "$WG_KEY_DIR/publickey")

# ========================== Besu keys ========================================
BESU_ROLES=("rpc" "validator-isego-1" "validator-isego-2")

for role in "${BESU_ROLES[@]}"; do
  KEY_DIR="${ISEGO_DIR}/${role}"
  if besu_key_material_complete "$KEY_DIR"; then
    log_info "Besu key material for $role already exists; generation skipped."
  else
    if [[ -f "$KEY_DIR/key" ]]; then
      log_warn "Incomplete Besu key material for $role in $KEY_DIR; derived files will be regenerated."
    fi
    generate_besu_key "$KEY_DIR"
  fi
done

# ========================== RSA signing key ==================================
SIGN_KEY="${ISEGO_DIR}/signing-key.pem"
SIGN_PUB="${ISEGO_DIR}/signing-pub.pem"

if [[ -f "$SIGN_KEY" && -f "$SIGN_PUB" ]]; then
  log_info "Signing key already exists; generation skipped."
elif [[ -f "$SIGN_KEY" ]]; then
  openssl rsa -in "$SIGN_KEY" -pubout -out "$SIGN_PUB" 2>/dev/null
  chmod 600 "$SIGN_KEY"
  chmod 644 "$SIGN_PUB"
  log_info "Signing public key regenerated from existing private key."
else
  openssl genrsa -out "$SIGN_KEY" 2048 2>/dev/null
  openssl rsa -in "$SIGN_KEY" -pubout -out "$SIGN_PUB" 2>/dev/null
  chmod 600 "$SIGN_KEY"
  chmod 644 "$SIGN_PUB"
  log_info "RSA signing key pair generated."
fi

# ========================== node-registration.json ==========================
REG_FILE="${ISEGO_DIR}/node-registration.json"

# Read ISEGO public keys and validator addresses.
V1_PUB=$(cat "$ISEGO_DIR/validator-isego-1/key.pub")
V1_ADDR=$(cat "$ISEGO_DIR/validator-isego-1/address")
V2_PUB=$(cat "$ISEGO_DIR/validator-isego-2/key.pub")
V2_ADDR=$(cat "$ISEGO_DIR/validator-isego-2/address")
RPC_PUB=$(cat "$ISEGO_DIR/rpc/key.pub")

jq -n \
  --arg role "isego" \
  --arg wgPub "$WG_PUB" \
  --arg wgEndpoint "$WG_ENDPOINT_ARG" \
  --arg wgVpnIp "$WG_IP_ARG" \
  --arg v1Pub "$V1_PUB" \
  --arg v1Addr "$V1_ADDR" \
  --arg v2Pub "$V2_PUB" \
  --arg v2Addr "$V2_ADDR" \
  --arg rpcPub "$RPC_PUB" \
  --arg runtime "Ubuntu/Debian + Docker Engine + WireGuard + bash" \
  '{
    role: $role,
    wireguardPublicKey: $wgPub,
    wireguardEndpoint: $wgEndpoint,
    wireguardVpnIp: $wgVpnIp,
    besuNodes: {
      "validator-isego-1": { publicKey: $v1Pub, address: $v1Addr },
      "validator-isego-2": { publicKey: $v2Pub, address: $v2Addr },
      rpc:                 { publicKey: $rpcPub }
    },
    runtimeVersion: $runtime,
    generatedAt: (now | strftime("%Y-%m-%dT%H:%M:%SZ"))
  }' > "$REG_FILE"

log_info "Registration written: $REG_FILE"

# ========================== Resumen =========================================
cat <<EOF

========================================================================
  ISEGO bootstrap complete
========================================================================
  Directory:           $ISEGO_DIR
  WireGuard pub key:   $WG_PUB
  WireGuard VPN IP:    $WG_IP_ARG
  WireGuard endpoint:  $WG_ENDPOINT_ARG
  Validator ISEGO-1:   $V1_ADDR
  Validator ISEGO-2:   $V2_ADDR
  Signing public key:  $SIGN_PUB
  Registration file:   $REG_FILE

  Next steps:
    1. Send $SIGN_PUB to the company and auditor operators.
    2. Collect their node-registration.json files.
    3. Run pti ops network wireguard generate --config <env> --out <dir>.
    4. Activate WireGuard on each host.
========================================================================
EOF

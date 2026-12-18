#!/usr/bin/env bash
# =============================================================================
# bootstrap-node.sh — One-time setup for an external validator node
# =============================================================================
# Run this script ONCE before any election.  It generates the cryptographic
# keys your node needs (WireGuard VPN keys and a Besu validator key) and
# produces a node-registration.json file that you send to ISEGO.
#
# Your private keys never leave this machine.
# =============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=../common/lib.sh
source "$SCRIPT_DIR/../common/lib.sh"

# ── Parameters ─────────────────────────────────────────────────────────────────
CONFIG_FILE=""
ROLE=""
WG_IP=""
WG_ENDPOINT=""

usage() {
  cat <<'USAGE'
Usage: bootstrap-node.sh --config <file> [--role <name>] [--wg-ip <IP>] [--wg-endpoint <HOST:PORT>]

One-time setup for an external validator node.  Run this once per machine
before joining any election.

Required:
  --config <file>  Explicit P22.1 configuration file.

Optional overrides:
  --role           Your node identifier, as provided by ISEGO (e.g. empresa).
                   If omitted, EXTERNAL_ROLE is read from config.
  --wg-ip          Your WireGuard VPN IP, as provided by ISEGO (e.g. 10.10.0.2).
                   If omitted, EXTERNAL_WG_IP is read from config.
  --wg-endpoint    Your public WireGuard endpoint, host:port.
                   If omitted, EXTERNAL_WG_ENDPOINT is read from config.
  --help           Show this help.

Config keys used:
  BESU_*, WIREGUARD_*, EXTERNAL_ROLE, EXTERNAL_WG_IP, EXTERNAL_WG_ENDPOINT.

The exact values for --role, --wg-ip and --wg-endpoint are provided by ISEGO.
Copy-paste the command they send you.

Example:
  ./external/bootstrap-node.sh \
    --config ./external/company.env \
    --role empresa \
    --wg-ip 10.10.0.2 \
    --wg-endpoint 203.0.113.5:51820
USAGE
  exit 0
}

# ── Argument parsing ───────────────────────────────────────────────────────────
while [[ $# -gt 0 ]]; do
  case "$1" in
    --config)      CONFIG_FILE="$2";  shift 2 ;;
    --role)        ROLE="$2";        shift 2 ;;
    --wg-ip)       WG_IP="$2";       shift 2 ;;
    --wg-endpoint) WG_ENDPOINT="$2"; shift 2 ;;
    --help|-h)     usage ;;
    *) die "Unknown option: $1  Run with --help to see usage." ;;
  esac
done

# ── Validation ─────────────────────────────────────────────────────────────────
[[ -n "$CONFIG_FILE" ]] || die "--config <file> is required. Run with --help."
load_blockchain_vpn_config "$CONFIG_FILE"

if [[ -z "$ROLE" && -n "${EXTERNAL_ROLE:-}" ]]; then ROLE="$EXTERNAL_ROLE"; fi
if [[ -z "$WG_IP" && -n "${EXTERNAL_WG_IP:-}" ]]; then WG_IP="$EXTERNAL_WG_IP"; fi
if [[ -z "$WG_ENDPOINT" && -n "${EXTERNAL_WG_ENDPOINT:-}" ]]; then WG_ENDPOINT="$EXTERNAL_WG_ENDPOINT"; fi

[[ -n "$ROLE"        ]] || die "--role is required.  Run with --help to see usage."
[[ -n "$WG_IP"       ]] || die "--wg-ip is required.  Run with --help to see usage."
[[ -n "$WG_ENDPOINT" ]] || die "--wg-endpoint is required.  Run with --help to see usage."
require_valid_role "--role" "$ROLE"
validate_wg_ip "$WG_IP" "External WireGuard IP"
validate_wg_endpoint "$WG_ENDPOINT" "External WireGuard endpoint"

# ── Preflight checks ───────────────────────────────────────────────────────────
require_base_tools
if ! localhost_mode_enabled; then
  require_wg_tools
fi
ensure_besu_image

# ── Directories ────────────────────────────────────────────────────────────────
NODE_DIR="${BASE_DATA_DIR}/${ROLE}"
mkdir -p "$NODE_DIR"

# ── WireGuard keys ─────────────────────────────────────────────────────────────
WG_KEY_DIR="${NODE_DIR}/wireguard"

if [[ -f "$WG_KEY_DIR/privatekey" && -f "$WG_KEY_DIR/publickey" ]]; then
  if ! localhost_mode_enabled; then
    ensure_real_wg_keys "$WG_KEY_DIR"
  fi
  log_info "WireGuard keys already exist — skipping generation."
else
  if localhost_mode_enabled; then
    generate_localhost_wg_keys "$WG_KEY_DIR"
  else
    generate_wg_keys "$WG_KEY_DIR"
  fi
fi

WG_PUBLIC_KEY="$(cat "$WG_KEY_DIR/publickey")"

# ── Besu validator key ─────────────────────────────────────────────────────────
VALIDATOR_DIR="${NODE_DIR}/validator"

if besu_key_material_complete "$VALIDATOR_DIR"; then
  log_info "Besu validator key already exists — skipping generation."
else
  if [[ -f "$VALIDATOR_DIR/key" ]]; then
    log_warn "Incomplete Besu key material in $VALIDATOR_DIR — regenerating derived files."
  fi
  generate_besu_key "$VALIDATOR_DIR"
fi

BESU_PUBLIC_KEY="$(cat "$VALIDATOR_DIR/key.pub")"
BESU_ADDRESS="$(cat "$VALIDATOR_DIR/address")"

# ── node-registration.json ─────────────────────────────────────────────────────
REG_FILE="${NODE_DIR}/node-registration.json"

jq -n \
  --arg role         "$ROLE" \
  --arg wgPub        "$WG_PUBLIC_KEY" \
  --arg wgEndpoint   "$WG_ENDPOINT" \
  --arg wgVpnIp      "$WG_IP" \
  --arg besuPub      "$BESU_PUBLIC_KEY" \
  --arg besuAddr     "$BESU_ADDRESS" \
  '{
    role:                    $role,
    wireguardPublicKey:      $wgPub,
    wireguardEndpoint:       $wgEndpoint,
    wireguardVpnIp:          $wgVpnIp,
    besuValidatorPublicKey:  $besuPub,
    besuValidatorAddress:    $besuAddr,
    generatedAt:             (now | strftime("%Y-%m-%dT%H:%M:%SZ"))
  }' > "$REG_FILE"

# ── Summary ────────────────────────────────────────────────────────────────────
print_box "Node $ROLE — bootstrap complete" \
  "Data directory      : $NODE_DIR" \
  "WireGuard public key: $WG_PUBLIC_KEY" \
  "WireGuard VPN IP    : $WG_IP" \
  "WireGuard endpoint  : $WG_ENDPOINT" \
  "Besu validator key  : $BESU_PUBLIC_KEY" \
  "Besu address        : $BESU_ADDRESS" \
  "Registration file   : $REG_FILE" \
  "" \
  "IMPORTANT:" \
  "  Your private keys are stored in $NODE_DIR" \
  "  and must never leave this machine." \
  "" \
  "Next steps:" \
  "  1. Send ONLY the registration file to ISEGO (secure channel):" \
  "       $REG_FILE" \
  "  2. Wait for ISEGO to send you:" \
  "       - signing-pub.pem  (ISEGO public signing key)" \
  "       - An election activation bundle when an election starts"

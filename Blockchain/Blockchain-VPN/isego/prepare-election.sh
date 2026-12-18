#!/usr/bin/env bash
# ============================================================================
# prepare-election.sh - Prepare all Besu election artifacts for ISEGO
# ============================================================================
# Usage:
#   ./isego/prepare-election.sh \
#     --config ./ops/isego.env \
#     --election-id election-001 \
#     --chain-id 1337 \
#     --empresa-reg  <path/empresa-registration.json> \
#     --auditora-reg <path/auditora-registration.json>
#
# What this script does:
#   1. Generates genesis.json and static-nodes.json.
#   2. Writes Besu config.toml for ISEGO and external validator nodes.
#   3. Signs the election manifest and activation bundles.
#
# Safety:
#   - Refuses to overwrite an existing election directory.
#   - Reads operational values only from --config and required flags.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "$SCRIPT_DIR/../common/lib.sh"

CONFIG_FILE=""
ELECTION_ID="" CHAIN_ID="" EMPRESA_REG="" AUDITORA_REG=""

usage() {
  cat <<'USAGE'
Usage: prepare-election.sh --config <file> --election-id <id> --chain-id <n> --empresa-reg <file> --auditora-reg <file>

Prepare all Besu election artifacts: genesis, static nodes, node configs, manifest and bundles.

Required:
  --config <file>    Explicit P22.1 configuration file.
  --election-id      Unique election identifier (e.g. election-001).
  --chain-id         Besu chain ID (positive integer).
  --empresa-reg      Company node-registration.json.
  --auditora-reg     Auditor node-registration.json.

Config keys used:
  BESU_*, WIREGUARD_*, RPC_P2P_PORT, VALIDATOR_*_P2P_PORT,
  QBFT_*, DEFAULT_GAS_LIMIT, MIN_GAS_PRICE, PTI_MODE.

Exit codes:
  0 on success; non-zero on validation, Docker/Besu or signing failure.
USAGE
  exit "${1:-1}"
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --config)       CONFIG_FILE="$2";  shift 2 ;;
    --election-id)  ELECTION_ID="$2"; shift 2 ;;
    --chain-id)     CHAIN_ID="$2";    shift 2 ;;
    --empresa-reg)  EMPRESA_REG="$2"; shift 2 ;;
    --auditora-reg) AUDITORA_REG="$2"; shift 2 ;;
    --help|-h)      usage 0 ;;
    *) usage ;;
  esac
done

[[ -n "$CONFIG_FILE" ]] || die "--config <file> is required. Run with --help."

# Preserve CLI values before sourcing the config file. The loader uses
# `set -a; source`, so matching keys in the config must not override flags.
_CLI_ELECTION_ID="$ELECTION_ID"
_CLI_CHAIN_ID="$CHAIN_ID"
_CLI_EMPRESA_REG="$EMPRESA_REG"
_CLI_AUDITORA_REG="$AUDITORA_REG"

load_besu_network_config "$CONFIG_FILE"

# Restore CLI values (flags must win over config defaults).
ELECTION_ID="$_CLI_ELECTION_ID"
CHAIN_ID="$_CLI_CHAIN_ID"
EMPRESA_REG="$_CLI_EMPRESA_REG"
AUDITORA_REG="$_CLI_AUDITORA_REG"

[[ -n "$ELECTION_ID" && -n "$CHAIN_ID" && -n "$EMPRESA_REG" && -n "$AUDITORA_REG" ]] || usage
require_positive_int "--chain-id" "$CHAIN_ID"

# ========================== Validation =======================================
ISEGO_DIR="${BASE_DATA_DIR}/isego"
require_dir "$ISEGO_DIR"
require_file "$ISEGO_DIR/signing-key.pem"
require_file "$EMPRESA_REG"
require_file "$AUDITORA_REG"

ensure_besu_image

# ========================== Read keys ========================================
log_info "Reading keys and registrations..."

# ISEGO validators.
V1_PUB=$(cat "$ISEGO_DIR/validator-isego-1/key.pub")
V1_ADDR=$(cat "$ISEGO_DIR/validator-isego-1/address")
V2_PUB=$(cat "$ISEGO_DIR/validator-isego-2/key.pub")
V2_ADDR=$(cat "$ISEGO_DIR/validator-isego-2/address")
RPC_PUB=$(cat "$ISEGO_DIR/rpc/key.pub")
RPC_ADDR=$(cat "$ISEGO_DIR/rpc/address")

# ISEGO WireGuard.
ISEGO_REG="${ISEGO_DIR}/node-registration.json"
require_file "$ISEGO_REG"
ISEGO_WG_VPN=$(json_field "$ISEGO_REG" "wireguardVpnIp")

# Company.
EMP_PUB=$(json_field "$EMPRESA_REG" "besuValidatorPublicKey")
EMP_ADDR=$(json_field "$EMPRESA_REG" "besuValidatorAddress")
EMP_WG_VPN=$(json_field "$EMPRESA_REG" "wireguardVpnIp")

# Auditor.
AUD_PUB=$(json_field "$AUDITORA_REG" "besuValidatorPublicKey")
AUD_ADDR=$(json_field "$AUDITORA_REG" "besuValidatorAddress")
AUD_WG_VPN=$(json_field "$AUDITORA_REG" "wireguardVpnIp")

EMP_P2P_PORT="$VALIDATOR_EMPRESA_P2P_PORT"
AUD_P2P_PORT="$VALIDATOR_AUDITORA_P2P_PORT"

# ========================== Validate WireGuard IPs ============================
if localhost_mode_enabled; then
  log_warn "LOCALHOST_MODE active: WireGuard IP validation skipped in local mode"
else
  validate_wg_ip "$ISEGO_WG_VPN" "ISEGO wireguardVpnIp"
  validate_wg_ip "$EMP_WG_VPN"   "Empresa wireguardVpnIp"
  validate_wg_ip "$AUD_WG_VPN"   "Auditora wireguardVpnIp"
fi

# ========================== Create election directory =========================
ELEC_DIR="$(election_dir "$ELECTION_ID")"
if [[ -d "$ELEC_DIR" ]]; then
  die "Election directory already exists: $ELEC_DIR. Remove it explicitly before regenerating."
fi
mkdir -p "$ELEC_DIR"

# Per-node directories.
NODES=("rpc" "validator-isego-1" "validator-isego-2" "validator-empresa" "validator-auditora")
for node in "${NODES[@]}"; do
  mkdir -p "$ELEC_DIR/$node"
done

log_info "Election directory: $ELEC_DIR"

# ========================== QBFT extraData ==================================
log_info "Generating QBFT extraData..."

# Sort validator addresses; QBFT requires ascending order.
VALIDATORS_JSON="$ELEC_DIR/validators.json"
jq -n \
  --arg a1 "$V1_ADDR" \
  --arg a2 "$V2_ADDR" \
  --arg a3 "$EMP_ADDR" \
  --arg a4 "$AUD_ADDR" \
  '[$a1, $a2, $a3, $a4] | sort' > "$VALIDATORS_JSON"

EXTRA_DATA=$(generate_qbft_extra_data "$VALIDATORS_JSON")
[[ -n "$EXTRA_DATA" ]] || die "Failed to generate QBFT extraData. Verify that the Besu image works."
log_info "extraData: ${EXTRA_DATA:0:40}..."

# ========================== genesis.json ====================================
log_info "Generating genesis.json..."

GENESIS_FILE="$ELEC_DIR/genesis.json"

# Pre-fund the RPC node address (deployer for smart contracts) with
# a large balance on the private chain. Without this, deploy.js and
# the relayer cannot sign transactions.
DEPLOYER_ALLOC_ADDR="${RPC_ADDR#0x}"

jq -n \
  --argjson chainId "$CHAIN_ID" \
  --argjson blockPeriod "$QBFT_BLOCK_PERIOD_SECONDS" \
  --argjson epochLength "$QBFT_EPOCH_LENGTH" \
  --argjson requestTimeout "$QBFT_REQUEST_TIMEOUT_SECONDS" \
  --arg emptyBlockPeriod "$QBFT_EMPTY_BLOCK_PERIOD_SECONDS" \
  --arg gasLimit "$DEFAULT_GAS_LIMIT" \
  --arg extraData "$EXTRA_DATA" \
  --arg deployerAddr "$DEPLOYER_ALLOC_ADDR" \
  '{
    config: {
      chainId: $chainId,
      berlinBlock: 0,
      londonBlock: 0,
      shanghaiTime: 0,
      zeroBaseFee: true,
      qbft: ({
        blockperiodseconds: $blockPeriod,
        epochlength: $epochLength,
        requesttimeoutseconds: $requestTimeout
      } + (if $emptyBlockPeriod == "" then {} else {
        emptyblockperiodseconds: ($emptyBlockPeriod | tonumber)
      } end))
    },
    nonce: "0x0",
    timestamp: "0x0",
    gasLimit: $gasLimit,
    difficulty: "0x1",
    mixHash: "0x63746963616c2062797a616e74696e65206661756c7420746f6c6572616e6365",
    coinbase: "0x0000000000000000000000000000000000000000",
    alloc: {
      ($deployerAddr): {
        "balance": "0x200000000000000000000000000000000000000000000000000000000000000"
      }
    },
    extraData: $extraData
  }' > "$GENESIS_FILE"

GENESIS_HASH=$(file_sha256 "$GENESIS_FILE")
log_info "genesis.json written (SHA256: $GENESIS_HASH)"

# ========================== static-nodes.json ===============================
log_info "Generating static-nodes.json..."

# Remove 0x prefix from public keys for enode URLs.
strip_0x() { echo "${1#0x}"; }

RPC_PUB_RAW=$(strip_0x "$RPC_PUB")
V1_PUB_RAW=$(strip_0x "$V1_PUB")
V2_PUB_RAW=$(strip_0x "$V2_PUB")
EMP_PUB_RAW=$(strip_0x "$EMP_PUB")
AUD_PUB_RAW=$(strip_0x "$AUD_PUB")

STATIC_NODES_FILE="$ELEC_DIR/static-nodes.json"
jq -n \
  --arg rpc  "enode://${RPC_PUB_RAW}@${ISEGO_WG_VPN}:${RPC_P2P_PORT}" \
  --arg v1   "enode://${V1_PUB_RAW}@${ISEGO_WG_VPN}:${VALIDATOR_ISEGO1_P2P_PORT}" \
  --arg v2   "enode://${V2_PUB_RAW}@${ISEGO_WG_VPN}:${VALIDATOR_ISEGO2_P2P_PORT}" \
  --arg emp  "enode://${EMP_PUB_RAW}@${EMP_WG_VPN}:${EMP_P2P_PORT}" \
  --arg aud  "enode://${AUD_PUB_RAW}@${AUD_WG_VPN}:${AUD_P2P_PORT}" \
  '[$rpc, $v1, $v2, $emp, $aud]' > "$STATIC_NODES_FILE"

log_info "static-nodes.json written; all enodes use WireGuard IPs."

if ! localhost_mode_enabled; then
  validate_static_nodes_wg_ips "$STATIC_NODES_FILE" "$WG_SUBNET"
  log_info "static-nodes.json verified: all enodes use WireGuard IPs."
fi

# ========================== Per-node configs =================================
log_info "Generating per-node Besu configurations..."

generate_node_config() {
  local role="$1" template="$2" p2p_host="$3" p2p_port="$4"
  local node_dir="$ELEC_DIR/$role"
  local config_file="$node_dir/config.toml"

  cp "$template" "$config_file"

  if [[ "$role" == "rpc" ]]; then
    sed -i "s/^rpc-http-port=.*/rpc-http-port=$RPC_HTTP_PORT/" "$config_file"
  fi

  # Append runtime-specific network and logging values.
  {
    echo ""
    echo "# --- Generated by prepare-election.sh ---"
    echo "p2p-host=\"$p2p_host\""
    echo "p2p-port=$p2p_port"
    echo "min-gas-price=$MIN_GAS_PRICE"
    echo "logging=\"$BESU_LOG_LEVEL\""
  } >> "$config_file"

  # The RPC node listens on its WireGuard IP only (or 0.0.0.0 in localhost mode
  # so Docker containers can reach it via host.docker.internal).
  if [[ "$role" == "rpc" ]]; then
    if localhost_mode_enabled; then
      echo "rpc-http-host=\"0.0.0.0\"" >> "$config_file"
    else
      echo "rpc-http-host=\"$p2p_host\"" >> "$config_file"
    fi
  fi

  # Copy shared chain artifacts.
  cp "$GENESIS_FILE" "$node_dir/genesis.json"
  cp "$STATIC_NODES_FILE" "$node_dir/static-nodes.json"
}

TMPL_DIR="$SCRIPT_DIR/templates"

# ISEGO nodes.
generate_node_config "rpc"                "$TMPL_DIR/config-rpc.toml"        "$ISEGO_WG_VPN" "$RPC_P2P_PORT"
generate_node_config "validator-isego-1"  "$TMPL_DIR/config-validator.toml"  "$ISEGO_WG_VPN" "$VALIDATOR_ISEGO1_P2P_PORT"
generate_node_config "validator-isego-2"  "$TMPL_DIR/config-validator.toml"  "$ISEGO_WG_VPN" "$VALIDATOR_ISEGO2_P2P_PORT"

# External nodes.
generate_node_config "validator-empresa"  "$TMPL_DIR/config-validator.toml"  "$EMP_WG_VPN"   "$EMP_P2P_PORT"
generate_node_config "validator-auditora" "$TMPL_DIR/config-validator.toml"  "$AUD_WG_VPN"   "$AUD_P2P_PORT"

# Copy ISEGO private keys to their election node directories.
for role in rpc validator-isego-1 validator-isego-2; do
  cp "$ISEGO_DIR/$role/key" "$ELEC_DIR/$role/key"
  chmod 600 "$ELEC_DIR/$role/key"
done

log_info "Besu configurations generated for all nodes."

# ========================== election-manifest.json ===========================
log_info "Generating election-manifest.json..."

MANIFEST_FILE="$ELEC_DIR/election-manifest.json"
STATIC_NODES_HASH=$(file_sha256 "$STATIC_NODES_FILE")

jq -n \
  --arg electionId "$ELECTION_ID" \
  --argjson chainId "$CHAIN_ID" \
  --arg bundleVersion "1.0.0" \
  --arg genesisHash "$GENESIS_HASH" \
  --arg staticNodesHash "$STATIC_NODES_HASH" \
  --arg v1Addr "$V1_ADDR" \
  --arg v2Addr "$V2_ADDR" \
  --arg empAddr "$EMP_ADDR" \
  --arg audAddr "$AUD_ADDR" \
  --arg isegoWg "$ISEGO_WG_VPN" \
  --arg empWg "$EMP_WG_VPN" \
  --arg audWg "$AUD_WG_VPN" \
  --argjson rpcP2P "$RPC_P2P_PORT" \
  --argjson v1P2P "$VALIDATOR_ISEGO1_P2P_PORT" \
  --argjson v2P2P "$VALIDATOR_ISEGO2_P2P_PORT" \
  --argjson empP2P "$EMP_P2P_PORT" \
  --argjson audP2P "$AUD_P2P_PORT" \
  --argjson rpcHttp "$RPC_HTTP_PORT" \
  '{
    electionId: $electionId,
    chainId: $chainId,
    bundleVersion: $bundleVersion,
    genesisHash: $genesisHash,
    staticNodesHash: $staticNodesHash,
    validators: [
      { role: "validator-isego-1",  address: $v1Addr },
      { role: "validator-isego-2",  address: $v2Addr },
      { role: "validator-empresa",  address: $empAddr },
      { role: "validator-auditora", address: $audAddr }
    ],
    nodes: {
      rpc:                 { host: $isegoWg, p2pPort: $rpcP2P, httpPort: $rpcHttp },
      "validator-isego-1": { host: $isegoWg, p2pPort: $v1P2P },
      "validator-isego-2": { host: $isegoWg, p2pPort: $v2P2P },
      "validator-empresa": { host: $empWg,   p2pPort: $empP2P },
      "validator-auditora":{ host: $audWg,   p2pPort: $audP2P }
    },
    wireguardPeers: [ $isegoWg, $empWg, $audWg ],
    artifacts: [ "genesis.json", "static-nodes.json", "config.toml" ],
    generatedAt: (now | strftime("%Y-%m-%dT%H:%M:%SZ"))
  }' > "$MANIFEST_FILE"

# Sign the manifest.
sign_file "$ISEGO_DIR/signing-key.pem" "$MANIFEST_FILE" "$ELEC_DIR/election-manifest.sig"
log_info "election-manifest.json written and signed."

# ========================== Activation bundles ===============================
log_info "Generating activation bundles..."

create_bundle() {
  local target_role="$1"
  local bundle_dir="$ELEC_DIR/bundle-${target_role}"
  mkdir -p "$bundle_dir"

  # Copy artifacts into the bundle.
  cp "$ELEC_DIR/validator-${target_role}/genesis.json"       "$bundle_dir/"
  cp "$ELEC_DIR/validator-${target_role}/static-nodes.json"  "$bundle_dir/"
  cp "$ELEC_DIR/validator-${target_role}/config.toml"        "$bundle_dir/"
  cp "$MANIFEST_FILE"                                         "$bundle_dir/"
  cp "$ELEC_DIR/election-manifest.sig"                        "$bundle_dir/"

  # Generate checksums for bundle files.
  (cd "$bundle_dir" && sha256sum genesis.json static-nodes.json config.toml election-manifest.json > checksums.sha256)

  # Package bundle.
  local bundle_tar="$ELEC_DIR/bundle-${target_role}-${ELECTION_ID}.tar.gz"
  tar -czf "$bundle_tar" -C "$ELEC_DIR" "bundle-${target_role}"

  # Sign bundle.
  sign_file "$ISEGO_DIR/signing-key.pem" "$bundle_tar" "${bundle_tar}.sig"

  log_info "Bundle written: $bundle_tar"
  log_info "Signature:      ${bundle_tar}.sig"
}

create_bundle "empresa"
create_bundle "auditora"

# ========================== Resumen =========================================
cat <<EOF

========================================================================
  Election $ELECTION_ID prepared
========================================================================
  Directory:        $ELEC_DIR
  Chain ID:         $CHAIN_ID
  Genesis hash:     $GENESIS_HASH
  Validators:
    ISEGO-1:  $V1_ADDR
    ISEGO-2:  $V2_ADDR
    Company:  $EMP_ADDR
    Auditor:  $AUD_ADDR

  Bundles:
    $ELEC_DIR/bundle-empresa-${ELECTION_ID}.tar.gz
    $ELEC_DIR/bundle-auditora-${ELECTION_ID}.tar.gz

  Next steps:
    1. Send each bundle plus .sig to the matching external host.
    2. Run isego/start-election.sh --config <file> --election-id $ELECTION_ID.
    3. On each external host, run external/start-election.sh --config <file> --bundle <bundle.tar.gz> --signing-pub <pub.pem>.
========================================================================
EOF

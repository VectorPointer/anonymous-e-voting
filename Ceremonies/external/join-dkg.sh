#!/usr/bin/env bash
# =============================================================================
# join-dkg.sh — Join a Distributed Key Generation (DKG) ceremony
# =============================================================================
# Run this script when ISEGO invites you to participate in a DKG ceremony.
# It connects your machine to the ISEGO relay and completes your portion of
# the threshold key generation protocol.
#
# What this script does:
#   - Connects outbound to the ISEGO relay server (wss://)
#   - Generates and stores your local secret share
#   - Never sends your private material outside this machine
#
# Do not type the parameters by hand.  ISEGO will provide the exact command
# to run, including all required values.  Copy-paste it.
# =============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=../common/lib.sh
source "$SCRIPT_DIR/../common/lib.sh"

# ── Parameters ─────────────────────────────────────────────────────────────────
CONFIG_FILE=""
PORTAL_ELECTION_ID=""
PROTOCOL_ELECTION_ID=""
CEREMONY_ID=""
TRUSTEE_ID=""
TRUSTEE_INDEX=""
THRESHOLD=""
TRUSTEE_COUNT=""
RELAY_URL=""
SOURCE_IP=""
DATA_DIR_OVERRIDE=""

usage() {
  cat <<'USAGE'
Usage: join-dkg.sh \
         --config                <file> \
         --portal-election-id    <uuid> \
         --protocol-election-id  <0x...> \
         --ceremony-id           <id> \
         --trustee-id            <name> \
         --trustee-index         <n> \
         --threshold             <n> \
         --trustee-count         <n> \
         --relay-url             <wss://host>

Join a Distributed Key Generation ceremony as an external trustee.

  --portal-election-id    Portal election UUID               (provided by ISEGO)
  --protocol-election-id  On-chain protocol election ID      (provided by ISEGO)
  --ceremony-id           Ceremony identifier                (provided by ISEGO)
  --trustee-id            Your trustee name                  (provided by ISEGO)
  --trustee-index         Your trustee index (1-based)       (provided by ISEGO)
  --threshold             Minimum trustees required to decrypt (provided by ISEGO)
  --trustee-count         Total number of trustees           (provided by ISEGO)
  --relay-url             WebSocket URL of the ISEGO relay   (provided by ISEGO)

Optional:
  --source-ip <ip>  Override the source IP sent to the relay (default: auto-detected)
  --data-dir <path> Override TRUSTEE_DATA_DIR from config
  --insecure-localhost  Allow ws:// connections (development only — never use in production)
  --help            Show this help

Config keys used:
  PTI_MODE, TRUSTEE_DATA_DIR, BACKEND_BASE_URL, CEREMONY_TRUSTEE_ID.

Do not type these values by hand.  ISEGO sends you the full command to run.
USAGE
  exit 0
}

# ── Argument parsing ───────────────────────────────────────────────────────────
while [[ $# -gt 0 ]]; do
  case "$1" in
    --config)               CONFIG_FILE="$2";          shift 2 ;;
    --portal-election-id)   PORTAL_ELECTION_ID="$2";   shift 2 ;;
    --protocol-election-id) PROTOCOL_ELECTION_ID="$2"; shift 2 ;;
    --ceremony-id)          CEREMONY_ID="$2";          shift 2 ;;
    --trustee-id)           TRUSTEE_ID="$2";           shift 2 ;;
    --trustee-index)        TRUSTEE_INDEX="$2";        shift 2 ;;
    --threshold)            THRESHOLD="$2";            shift 2 ;;
    --trustee-count)        TRUSTEE_COUNT="$2";        shift 2 ;;
    --relay-url)            RELAY_URL="$2";            shift 2 ;;
    --source-ip)            SOURCE_IP="$2";            shift 2 ;;
    --data-dir)             DATA_DIR_OVERRIDE="$2";    shift 2 ;;
    --insecure-localhost) export CEREMONIES_INSECURE=1; shift ;;
    --help|-h)           usage ;;
    *) die "Unknown option: $1  Run with --help to see usage." ;;
  esac
done

# ── Validation ─────────────────────────────────────────────────────────────────
[[ -n "$CONFIG_FILE" ]] || die "--config <file> is required. Run with --help."
load_ceremony_config "$CONFIG_FILE"
if [[ -z "$TRUSTEE_ID" && -n "${CEREMONY_TRUSTEE_ID:-}" ]]; then TRUSTEE_ID="$CEREMONY_TRUSTEE_ID"; fi
if [[ -n "$DATA_DIR_OVERRIDE" ]]; then DATA_DIR="$DATA_DIR_OVERRIDE"; else DATA_DIR="$TRUSTEE_DATA_DIR"; fi

[[ -n "$PORTAL_ELECTION_ID"   ]] || die "--portal-election-id is required."
[[ -n "$PROTOCOL_ELECTION_ID" ]] || die "--protocol-election-id is required."
[[ -n "$CEREMONY_ID"          ]] || die "--ceremony-id is required."
[[ -n "$TRUSTEE_ID"           ]] || die "--trustee-id is required."
[[ -n "$RELAY_URL"            ]] || die "--relay-url is required."
require_uuid "--portal-election-id" "$PORTAL_ELECTION_ID"
[[ "$PROTOCOL_ELECTION_ID" =~ ^0x[0-9a-fA-F]{64}$ ]] \
  || die "--protocol-election-id must be a 0x-prefixed 32-byte hex string (got: $PROTOCOL_ELECTION_ID)"
require_positive_int "--trustee-index"  "$TRUSTEE_INDEX"
require_positive_int "--threshold"      "$THRESHOLD"
require_positive_int "--trustee-count"  "$TRUSTEE_COUNT"
[[ "$THRESHOLD" -le "$TRUSTEE_COUNT" ]] \
  || die "--threshold ($THRESHOLD) cannot exceed --trustee-count ($TRUSTEE_COUNT)"
require_secure_ws_url "--relay-url" "$RELAY_URL"

# ── Preflight checks ───────────────────────────────────────────────────────────
require_base_tools
require_dir "$WORKSPACE_ROOT/Ceremonies/Trustees"
TRUSTEES_TSX="$(trustees_tsx)"

# ── Prepare data directory ─────────────────────────────────────────────────────
[[ -n "$DATA_DIR" ]] || die "--data-dir is required or TRUSTEE_DATA_DIR must be set in config."
mkdir -p "$DATA_DIR"

# ── Summary before starting ────────────────────────────────────────────────────
print_box "DKG ceremony — connecting as $TRUSTEE_ID" \
  "Election   : $PORTAL_ELECTION_ID" \
  "Protocol   : $PROTOCOL_ELECTION_ID" \
  "Ceremony   : $CEREMONY_ID" \
  "Trustee    : $TRUSTEE_ID  (index $TRUSTEE_INDEX)" \
  "Threshold  : ${THRESHOLD}-of-${TRUSTEE_COUNT}" \
  "Relay URL  : $RELAY_URL" \
  "Data dir   : $DATA_DIR" \
  $( [[ -n "$SOURCE_IP" ]] && echo "Source IP  : $SOURCE_IP" || true )

log_info "Starting DKG trustee process.  Press Ctrl+C to abort."

# ── Launch ─────────────────────────────────────────────────────────────────────
cd "$WORKSPACE_ROOT/Ceremonies/Trustees"
export RELAY_URL CEREMONY_ID PROTOCOL_ELECTION_ID TRUSTEE_ID TRUSTEE_INDEX THRESHOLD TRUSTEE_COUNT DATA_DIR
[[ -n "$SOURCE_IP" ]] && export TRUSTEE_SOURCE_IP="$SOURCE_IP"
exec env \
  -u BACKEND_BASE_URL \
  -u INTERNAL_API_KEY \
  -u PORTAL_ELECTION_ID \
  -u BACKEND_IMPORT_TRUSTEE_ID \
  "$TRUSTEES_TSX" src/cli/trustee.ts

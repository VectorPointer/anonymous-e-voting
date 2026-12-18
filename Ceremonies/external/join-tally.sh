#!/usr/bin/env bash
# =============================================================================
# join-tally.sh — Join a threshold tally decryption ceremony
# =============================================================================
# Run this script when ISEGO invites you to participate in the tally
# decryption for an election.  It connects your machine to the ISEGO
# TrusteeRouter and contributes your decryption share.
#
# What this script does:
#   - Fetches ceremony parameters from the ISEGO backend
#   - Connects outbound to the ISEGO TrusteeRouter (wss://)
#   - Submits your partial decryption using the secret share stored locally
#     during the DKG ceremony
#   - Never reconstructs the full tally key
#
# Do not type the parameters by hand.  ISEGO will provide the exact command
# to run.  Copy-paste it.
# =============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=../common/lib.sh
source "$SCRIPT_DIR/../common/lib.sh"

# ── Parameters ─────────────────────────────────────────────────────────────────
CONFIG_FILE=""
PORTAL_ELECTION_ID=""
TALLY_ID=""
TRUSTEE_ID=""
BACKEND_BASE_URL_OVERRIDE=""
ROUTER_URL_OVERRIDE=""
ROUTER_URL=""
SOURCE_IP=""
DATA_DIR_OVERRIDE=""

usage() {
  cat <<'USAGE'
Usage: join-tally.sh \
         --config                  <file> \
         --portal-election-id      <uuid> \
         --tally-id         <id> \
         --trustee-id       <name> \
         --backend-base-url <https://...> \
         --router-url       <wss://...>

Join a threshold tally decryption ceremony as an external trustee.

  --portal-election-id       Election UUID                           (provided by ISEGO)
  --tally-id          Tally session identifier                (provided by ISEGO)
  --trustee-id        Your trustee name                       (provided by ISEGO)
  --backend-base-url  ISEGO backend URL to fetch parameters   (provided by ISEGO)
  --router-url        WebSocket URL of the TrusteeRouter      (provided by ISEGO)

Optional:
  --source-ip <ip>  Override the source IP sent to the router (default: auto-detected)
  --data-dir <path> Override TRUSTEE_DATA_DIR from config
  --insecure-localhost  Allow http:// / ws:// connections (development only)
  --help            Show this help

Config keys used:
  PTI_MODE, TRUSTEE_DATA_DIR, BACKEND_BASE_URL, TRUSTEE_ROUTER_URL,
  CEREMONY_TRUSTEE_ID.

You must have completed join-dkg.sh for this election before running this script.
Do not type these values by hand — ISEGO sends you the full command to run.
USAGE
  exit 0
}

# ── Argument parsing ───────────────────────────────────────────────────────────
while [[ $# -gt 0 ]]; do
  case "$1" in
    --config)                  CONFIG_FILE="$2";           shift 2 ;;
    --portal-election-id)       PORTAL_ELECTION_ID="$2";       shift 2 ;;
    --tally-id)          TALLY_ID="$2";           shift 2 ;;
    --trustee-id)        TRUSTEE_ID="$2";         shift 2 ;;
    --backend-base-url)  BACKEND_BASE_URL_OVERRIDE="$2"; shift 2 ;;
    --router-url)        ROUTER_URL_OVERRIDE="$2";       shift 2 ;;
    --source-ip)         SOURCE_IP="$2";           shift 2 ;;
    --data-dir)          DATA_DIR_OVERRIDE="$2";   shift 2 ;;
    --insecure-localhost) export CEREMONIES_INSECURE=1; shift ;;
    --help|-h)           usage ;;
    *) die "Unknown option: $1  Run with --help to see usage." ;;
  esac
done

# ── Validation ─────────────────────────────────────────────────────────────────
[[ -n "$CONFIG_FILE" ]] || die "--config <file> is required. Run with --help."
load_ceremony_config "$CONFIG_FILE"
if [[ -z "$TRUSTEE_ID" && -n "${CEREMONY_TRUSTEE_ID:-}" ]]; then TRUSTEE_ID="$CEREMONY_TRUSTEE_ID"; fi
if [[ -n "$BACKEND_BASE_URL_OVERRIDE" ]]; then BACKEND_BASE_URL="$BACKEND_BASE_URL_OVERRIDE"; fi
if [[ -n "$ROUTER_URL_OVERRIDE" ]]; then ROUTER_URL="$ROUTER_URL_OVERRIDE"; elif [[ -n "${TRUSTEE_ROUTER_URL:-}" ]]; then ROUTER_URL="$TRUSTEE_ROUTER_URL"; fi
if [[ -n "$DATA_DIR_OVERRIDE" ]]; then DATA_DIR="$DATA_DIR_OVERRIDE"; else DATA_DIR="$TRUSTEE_DATA_DIR"; fi

[[ -n "$PORTAL_ELECTION_ID"      ]] || die "--portal-election-id is required."
[[ -n "$TALLY_ID"         ]] || die "--tally-id is required."
[[ -n "$TRUSTEE_ID"       ]] || die "--trustee-id is required."
[[ -n "$BACKEND_BASE_URL" ]] || die "--backend-base-url is required."
[[ -n "$ROUTER_URL"       ]] || die "--router-url is required."
require_uuid             "--portal-election-id"      "$PORTAL_ELECTION_ID"
require_secure_http_url  "--backend-base-url" "$BACKEND_BASE_URL"
require_secure_ws_url    "--router-url"       "$ROUTER_URL"

# ── Preflight checks ───────────────────────────────────────────────────────────
require_base_tools
require_dir "$WORKSPACE_ROOT/Ceremonies/Trustees"
TRUSTEES_TSX="$(trustees_tsx)"

# ── Prepare data directory ─────────────────────────────────────────────────────
[[ -n "$DATA_DIR" ]] || die "--data-dir is required or TRUSTEE_DATA_DIR must be set in config."
mkdir -p "$DATA_DIR"

# ── Fetch ceremony parameters from backend ─────────────────────────────────────
log_info "Fetching election parameters from backend ..."
ELECTION_JSON="$(backend_get_election "$BACKEND_BASE_URL" "$PORTAL_ELECTION_ID")"

ELECTION_HEX="$(    echo "$ELECTION_JSON" | jq -r '.protocolElectionId')"
CEREMONY_ID="$(     echo "$ELECTION_JSON" | jq -r '.dkgStatus.ceremonyId // empty')"
THRESHOLD="$(       echo "$ELECTION_JSON" | jq -r '.dkgStatus.threshold // empty')"
TRUSTEE_COUNT="$(   echo "$ELECTION_JSON" | jq -r '.dkgStatus.trustees | length')"
CANDIDATE_COUNT="$( echo "$ELECTION_JSON" | jq -r '.artifactsConfig.candidateCount // (.options | length)')"
TRUSTEE_INDEX="$(   echo "$ELECTION_JSON" | jq -r --arg id "$TRUSTEE_ID" \
                      '.dkgStatus.trustees[] | select(.trusteeId==$id) | .trusteeIndex')"

is_hex32 "$ELECTION_HEX" \
  || die "Backend returned a malformed vote ID: $ELECTION_HEX
       Contact ISEGO to verify the election is properly configured."
[[ -n "$CEREMONY_ID" ]] \
  || die "No DKG artifact found for election $PORTAL_ELECTION_ID.
       The DKG ceremony must complete before tally can begin."
require_positive_int "dkgStatus.threshold"   "$THRESHOLD"
require_positive_int "candidate count"       "$CANDIDATE_COUNT"
require_positive_int "trustee index"         "$TRUSTEE_INDEX"

# ── Summary before starting ────────────────────────────────────────────────────
print_box "Tally ceremony — connecting as $TRUSTEE_ID" \
  "Election   : $PORTAL_ELECTION_ID  ($ELECTION_HEX)" \
  "Ceremony   : $CEREMONY_ID" \
  "Tally      : $TALLY_ID" \
  "Trustee    : $TRUSTEE_ID  (index $TRUSTEE_INDEX)" \
  "Threshold  : ${THRESHOLD}-of-${TRUSTEE_COUNT}" \
  "Candidates : $CANDIDATE_COUNT" \
  "Router URL : $ROUTER_URL" \
  "Data dir   : $DATA_DIR" \
  $( [[ -n "$SOURCE_IP" ]] && echo "Source IP  : $SOURCE_IP" || true )

log_info "Starting tally trustee process.  Press Ctrl+C to abort."

# ── Launch ─────────────────────────────────────────────────────────────────────
cd "$WORKSPACE_ROOT/Ceremonies/Trustees"
PROTOCOL_ELECTION_ID="$ELECTION_HEX"
ROUTER_WS_URL="$ROUTER_URL"
export TALLY_ID PORTAL_ELECTION_ID PROTOCOL_ELECTION_ID CEREMONY_ID TRUSTEE_ID TRUSTEE_INDEX THRESHOLD \
       TRUSTEE_COUNT CANDIDATE_COUNT ROUTER_WS_URL DATA_DIR
[[ -n "$SOURCE_IP" ]] && export TRUSTEE_SOURCE_IP="$SOURCE_IP"
exec "$TRUSTEES_TSX" src/cli/trustee-tally.ts

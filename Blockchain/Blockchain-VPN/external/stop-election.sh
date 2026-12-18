#!/usr/bin/env bash
# =============================================================================
# stop-election.sh — Stop the local validator node for an election
# =============================================================================
# Stops the Besu container for a given election.  Your data is preserved and
# can be archived afterwards with archive-election.sh.
# =============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=../common/lib.sh
source "$SCRIPT_DIR/../common/lib.sh"

# ── Parameters ─────────────────────────────────────────────────────────────────
CONFIG_FILE=""
ELECTION_ID=""
ROLE=""

usage() {
  cat <<'USAGE'
Usage: stop-election.sh --config <file> --election-id <id> [--role <name>]

Stops the local Besu validator for an election.  Data is preserved.

Required:
  --config <file>  Explicit P22.1 configuration file.
  --election-id    Election identifier, as provided by ISEGO.

Optional:
  --role           Your node identifier. If omitted, EXTERNAL_ROLE is read from config.
  --help           Show this help.
USAGE
  exit 0
}

# ── Argument parsing ───────────────────────────────────────────────────────────
while [[ $# -gt 0 ]]; do
  case "$1" in
    --config)      CONFIG_FILE="$2";  shift 2 ;;
    --election-id) ELECTION_ID="$2"; shift 2 ;;
    --role)        ROLE="$2";        shift 2 ;;
    --help|-h)     usage ;;
    *) die "Unknown option: $1  Run with --help to see usage." ;;
  esac
done

# ── Validation ─────────────────────────────────────────────────────────────────
[[ -n "$CONFIG_FILE" ]] || die "--config <file> is required.  Run with --help to see usage."
load_blockchain_vpn_config "$CONFIG_FILE"
if [[ -z "$ROLE" && -n "${EXTERNAL_ROLE:-}" ]]; then ROLE="$EXTERNAL_ROLE"; fi
[[ -n "$ELECTION_ID" ]] || die "--election-id is required.  Run with --help to see usage."
[[ -n "$ROLE"        ]] || die "--role is required.  Run with --help to see usage."
require_valid_role "--role" "$ROLE"

# ── Preflight checks ───────────────────────────────────────────────────────────
require_base_tools

# ── Stop ───────────────────────────────────────────────────────────────────────
CNAME="$(container_name "$ELECTION_ID" "validator-${ROLE}")"
stop_container_safe "$CNAME"

# ── Summary ────────────────────────────────────────────────────────────────────
DATA_DIR="$(node_data_dir "$ELECTION_ID" "validator-${ROLE}")"
print_box "Validator $ROLE stopped — election $ELECTION_ID" \
  "Data preserved in: $DATA_DIR" \
  "" \
  "Next step:" \
  "  Archive local data:  ./external/archive-election.sh --election-id $ELECTION_ID --role $ROLE"

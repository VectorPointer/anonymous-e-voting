#!/usr/bin/env bash
# Imports a stored DKG public artifact into the Backend.
# Useful when the ceremony was run without auto-import (e.g. via dev.sh directly).
#
# Usage:
#   ./import-dkg-artifact.sh --election-id <uuid>
#   ./import-dkg-artifact.sh --election-id <uuid> --trustee-id isego
#   ./import-dkg-artifact.sh --election-id <uuid> --artifact-path /path/to/artifact.json

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WORKSPACE_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"

ELECTION_ID=""
TRUSTEE_ID="isego"
ARTIFACT_PATH=""
BACKEND_BASE_URL="${BACKEND_BASE_URL:-http://127.0.0.1:3000}"

usage() {
  cat <<'USAGE'
Usage: ./import-dkg-artifact.sh --election-id <uuid> [options]

Imports a locally stored DKG public artifact into the Backend.

Options:
  --election-id <uuid>         Election UUID (required)
  --trustee-id <id>            Trustee whose artifact to use (default: isego)
  --artifact-path <path>       Explicit path to the public artifact JSON
  --backend-base-url <u>        Backend base URL (default: http://127.0.0.1:3000)
  --help                       Show this help
USAGE
  exit "${1:-0}"
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --election-id) ELECTION_ID="$2"; shift 2 ;;
    --trustee-id) TRUSTEE_ID="$2"; shift 2 ;;
    --artifact-path) ARTIFACT_PATH="$2"; shift 2 ;;
    --backend-base-url) BACKEND_BASE_URL="$2"; shift 2 ;;
    --help|-h) usage 0 ;;
    *) echo "Unknown option: $1" >&2; usage 1 ;;
  esac
done

if [[ -z "$ELECTION_ID" ]]; then
  ELECTION_ID="${ELECTION_UUID:-$(cat "$WORKSPACE_ROOT/.dev-election" 2>/dev/null || true)}"
fi
[[ -n "$ELECTION_ID" ]] || { echo "Error: --election-id is required (or set ELECTION_UUID / .dev-election)" >&2; usage 1; }

# Read INTERNAL_API_KEY from Backend/.env
BACKEND_ENV_PATH="$WORKSPACE_ROOT/Backend/.env"
[[ -f "$BACKEND_ENV_PATH" ]] || { echo "Error: $BACKEND_ENV_PATH not found" >&2; exit 1; }

INTERNAL_API_KEY="$(grep '^INTERNAL_API_KEY=' "$BACKEND_ENV_PATH" | cut -d= -f2- || true)"
[[ -n "$INTERNAL_API_KEY" ]] || {
  echo "Error: INTERNAL_API_KEY not found in $BACKEND_ENV_PATH" >&2
  exit 1
}

# Resolve artifact path
if [[ -z "$ARTIFACT_PATH" ]]; then
  ARTIFACT_PATH="$SCRIPT_DIR/data/${TRUSTEE_ID}/artifacts/ceremony-dkg-${ELECTION_ID}-public.json"
  if [[ ! -f "$ARTIFACT_PATH" ]]; then
    # Try matching by election ID prefix in filename
    ARTIFACT_PATH="$(find "$SCRIPT_DIR/data/${TRUSTEE_ID}/artifacts" -name "*${ELECTION_ID}*public.json" 2>/dev/null | head -1 || true)"
  fi
fi

[[ -n "$ARTIFACT_PATH" && -f "$ARTIFACT_PATH" ]] || {
  echo "Error: artifact not found for election $ELECTION_ID (trustee: $TRUSTEE_ID)" >&2
  echo "Looked for: $SCRIPT_DIR/data/${TRUSTEE_ID}/artifacts/ceremony-dkg-${ELECTION_ID}-public.json" >&2
  echo "Available artifacts:" >&2
  find "$SCRIPT_DIR/data" -name "*public.json" 2>/dev/null | sed 's/^/  /' >&2
  exit 1
}

echo "Importing DKG artifact..."
echo "  Election : $ELECTION_ID"
echo "  Artifact : $ARTIFACT_PATH"
echo "  Backend  : $BACKEND_BASE_URL"
echo ""

RESPONSE=$(curl -fsS \
  -X POST \
  -H "Authorization: Bearer $INTERNAL_API_KEY" \
  -H "Content-Type: application/json" \
  -H "X-Caller-Service: import-dkg-artifact-script" \
  -d "@$ARTIFACT_PATH" \
  "${BACKEND_BASE_URL}/internal/v1/elections/${ELECTION_ID}/import-dkg-artifact")

echo "Import successful."
echo ""
TALLY_KEY=$(echo "$RESPONSE" | grep -o '"tallyPublicKey":"[^"]*"' | cut -d'"' -f4 || true)
if [[ -n "$TALLY_KEY" ]]; then
  echo "Tally public key: ${TALLY_KEY:0:20}..."
fi

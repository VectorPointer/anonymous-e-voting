#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

# ── Production startup ──────────────────────────────────────────────────────
# Starts the component specified by the ROLE env var.
#
# ROLE=relay    → starts the Isego relay server
# ROLE=trustee  → starts a trustee node
#
# All other config comes from environment variables (see .env.example).

ROLE="${ROLE:-relay}"

case "$ROLE" in
  relay)
    echo "Starting Isego DKG Relay Server..."
    exec node --import tsx src/cli/relay.ts
    ;;
  trustee)
    echo "Starting Trustee Node [${TRUSTEE_ID:-unknown}]..."
    exec node --import tsx src/cli/trustee.ts
    ;;
  *)
    echo "Unknown ROLE: $ROLE (expected 'relay' or 'trustee')"
    exit 1
    ;;
esac

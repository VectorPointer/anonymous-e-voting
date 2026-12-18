#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

ROLE="${ROLE:-router}"

case "$ROLE" in
  router|trustee-router)
    echo "Starting TrusteeRouter..."
    exec node --import tsx TrusteeRouter/src/server.ts
    ;;
  relay|dkg-relay)
    echo "Starting DKG relay..."
    exec node --import tsx Trustees/src/cli/relay.ts
    ;;
  trustee|dkg-trustee)
    echo "Starting DKG trustee [${TRUSTEE_ID:-unknown}]..."
    exec node --import tsx Trustees/src/cli/trustee.ts
    ;;
  tally-trustee|tally)
    echo "Starting tally trustee [${TRUSTEE_ID:-unknown}]..."
    exec node --import tsx Trustees/src/cli/trustee-tally.ts
    ;;
  backend-https-proxy)
    echo "Starting backend HTTPS proxy..."
    exec node --import tsx Trustees/src/cli/backend-https-proxy.ts
    ;;
  *)
    echo "Unknown ROLE: $ROLE"
    echo "Expected one of: router, relay, trustee, tally-trustee, backend-https-proxy"
    exit 1
    ;;
esac

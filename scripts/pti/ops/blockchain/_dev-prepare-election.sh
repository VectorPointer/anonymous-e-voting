#!/usr/bin/env bash
# @sh-fallback shim — used by `pti ops blockchain prepare-election` in mode=development-local.
# Delegates to Backend npm scripts that already exist. Will be deleted once the
# typed `Shared/cli/blockchain/prepare-election.ts` lands and supports localhost.
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$SCRIPT_DIR/../../../.." && pwd)"
echo "[INFO] dev-prepare-election: create:election + upload:census + open:registration"
export PTI_NO_BROWSER=1
npm --prefix "$ROOT/Backend" run create:election
# ELECTION_UUID may be set to a human label (e.g. demo-localhost) by the
# caller. Override it with the real UUID that create:election wrote to
# .dev-election so that subsequent scripts target the right election.
ELECTION_UUID="$(cat "$ROOT/.dev-election")"
export ELECTION_UUID
npm --prefix "$ROOT/Backend" run upload:census
npm --prefix "$ROOT/Backend" run open:registration

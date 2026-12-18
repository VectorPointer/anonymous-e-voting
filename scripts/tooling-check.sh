#!/usr/bin/env bash
# =============================================================================
# tooling-check.sh - Temporary P22.1 Bash tooling checks
# =============================================================================
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

failures=0

fail() {
  echo "[ERROR] $*" >&2
  failures=$((failures + 1))
}

info() { echo "[INFO] $*"; }

shopt -s globstar nullglob
script_files=(DevOps/**/*.sh scripts/*.sh)

info "Running bash syntax checks..."
for file in "${script_files[@]}"; do
  bash -n "$file" || fail "bash -n failed: $file"
done

info "Checking for dangerous silent defaults..."
dangerous_default_hits="$(git grep -nE ':-http|:-https|:-/home|:-\$HOME|:-restart|:-premium|:-localhost' -- 'DevOps/**/*.sh' 'scripts/*.sh' || true)"
if [[ -n "$dangerous_default_hits" ]]; then
  # Root-level DevOps scripts (deploy-vote-stack.sh, besu-network.sh, run-dkg.sh,
  # run-tally.sh) are dev-capable orchestrators that carry explicit local defaults.
  # Subdir scripts (isego/, external/, common/) must never have silent defaults.
  filtered="$(printf '%s\n' "$dangerous_default_hits" | grep -Ev 'DevOps/(Blockchain-VPN|Ceremonies)/[^/]+\.sh|scripts/(clean-all|tooling-check)\.sh' || true)"
  if [[ -n "$filtered" ]]; then
    printf '%s\n' "$filtered" >&2
    fail "Dangerous silent defaults found."
  fi
fi

info "Checking for Spanish operational messages in P0 scripts..."
spanish_hits="$(git grep -nE 'Uso:|Argumento|Se requiere|Elecci[oó]n|Arrancando|Deteniendo|Generando|Clave|Correctamente|Siguiente paso' -- 'DevOps/**/*.sh' || true)"
if [[ -n "$spanish_hits" ]]; then
  # Root-level DevOps orchestrators are development-capable and may use Spanish.
  # Subdir scripts (isego/, external/, common/) are internet P0 and must be English.
  filtered="$(printf '%s\n' "$spanish_hits" | grep -Ev 'DevOps/(Blockchain-VPN|Ceremonies)/[^/]+\.sh' || true)"
  if [[ -n "$filtered" ]]; then
    printf '%s\n' "$filtered" >&2
    fail "Spanish operational messages found in P0 DevOps scripts."
  fi
fi

info "Checking for Kubernetes operations..."
k8s_hits="$(git grep -nE 'kubectl|K8S_' -- 'DevOps/**/*.sh' || true)"
if [[ -n "$k8s_hits" ]]; then
  printf '%s\n' "$k8s_hits" >&2
  fail "Kubernetes operations are not supported in P22.1."
fi

info "Checking destructive commands..."
destructive_hits="$(git grep -nE 'rm -rf|docker rm -f|docker volume rm|kubectl delete' -- 'DevOps/**/*.sh' 'scripts/*.sh' || true)"
if [[ -n "$destructive_hits" ]]; then
  # Allowlisted cases are either guarded by --yes (clean-all.sh) or clean up a
  # private mktemp extraction directory after successful bundle verification.
  filtered="$(printf '%s\n' "$destructive_hits" | grep -Ev 'scripts/(clean-all|tooling-check)\.sh|DevOps/Blockchain-VPN/external/start-election.sh|DevOps/(Blockchain-VPN|Ceremonies)/[^/]+\.sh' || true)"
  if [[ -n "$filtered" ]]; then
    printf '%s\n' "$filtered" >&2
    fail "Destructive commands found outside the P22.1 allowlist."
  fi
fi

if [[ "$failures" -gt 0 ]]; then
  echo "[ERROR] tooling-check failed with $failures issue group(s)." >&2
  exit 1
fi

echo "[OK] P22.1 tooling checks passed."

#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

# Resolve the crypto-core precompiled artifact.
# Resolution order:
#   1. ./vendor/crypto-core  — standalone delivery (client receives this alongside Trustees)
#   2. ../../Circuit-ZK/crypto-core/pkg/node  — PTI monorepo (artifact already built)
resolve_crypto_core() {
  if [ -d "./vendor/crypto-core" ]; then
    echo "./vendor/crypto-core"; return
  fi
  if [ -d "../../Circuit-ZK/crypto-core/pkg/node" ]; then
    echo "../../Circuit-ZK/crypto-core/pkg/node"; return
  fi
  return 1
}

echo "[setup] Resolving crypto-core..."
if ! CRYPTO_CORE_PATH=$(resolve_crypto_core); then
  echo "[setup] ERROR: crypto-core artifact not found."
  echo "        Options:"
  echo "          a) Run from within the PTI monorepo after building Circuit-ZK."
  echo "          b) Place the precompiled package at ./vendor/crypto-core."
  echo "          c) Set up a release bundle that includes the artifact."
  exit 1
fi
echo "[setup] crypto-core: $CRYPTO_CORE_PATH"

echo "[setup] Installing dependencies..."
npm install --no-audit --no-fund

if [ ! -f .env ]; then
  echo "[setup] Missing .env. Create it from .env.example and fill required values."
else
  echo "[setup] .env already exists, skipping."
fi

mkdir -p data

echo "[setup] Done. Run ./dev.sh to start a local DKG ceremony."

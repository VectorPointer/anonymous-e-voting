#!/usr/bin/env bash
# =============================================================================
# populate-env.sh - local development env provisioning
#
# Copies versioned .env.example files to their runtime .env locations and
# generates one coherent local secret set shared by Backend, CA, Relayer and
# Ceremonies. This script is for development-local only; production secrets must
# come from an external secret manager.
# =============================================================================
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

DRY_RUN=false
APPLY=false
FORCE=false

die() { printf 'error: %s\n' "$*" >&2; exit 1; }

usage() {
  cat <<'EOF'
Usage:
  scripts/populate-env.sh --dry-run [--force]
  scripts/populate-env.sh --yes     [--force]

Copies each .env.example to its .env and injects generated local secrets.
Existing .env files are NOT overwritten: only keys that still hold placeholder
values (e.g. "change-in-production", "REPLACE_*", or are empty) are repaired.
Pass --force to overwrite everything from scratch.

Flags:
  --dry-run   Show what would be copied and prepared. No changes.
  --yes       Apply the copies and generated local values.
  --force     Overwrite existing .env files.
  -h, --help  Show this message.
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --dry-run) DRY_RUN=true;  shift ;;
    --yes)     APPLY=true;    shift ;;
    --force)   FORCE=true;    shift ;;
    -h|--help) usage; exit 0 ;;
    *) die "unknown option: $1 - run --help" ;;
  esac
done

[[ "$DRY_RUN" == true && "$APPLY" == true ]] && die "--dry-run and --yes are mutually exclusive."
[[ "$DRY_RUN" != true && "$APPLY" != true ]] && { usage; die "pass --dry-run to preview or --yes to apply."; }

random_hex() {
  openssl rand -hex "$1"
}

replace_env() {
  local file="$1"
  local key="$2"
  local value="$3"
  TARGET_ENV_FILE="$file" TARGET_ENV_KEY="$key" TARGET_ENV_VALUE="$value" node <<'NODE'
const fs = require('fs')
const file = process.env.TARGET_ENV_FILE
const key = process.env.TARGET_ENV_KEY
const value = process.env.TARGET_ENV_VALUE
const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const pattern = new RegExp(`^#?${escaped}=.*$`)
const lines = fs.readFileSync(file, 'utf8').split(/\n/)
let replaced = false
const next = lines.map((line) => {
  if (!replaced && pattern.test(line)) {
    replaced = true
    return `${key}=${value}`
  }
  return line
})
if (!replaced) next.push(`${key}=${value}`)
fs.writeFileSync(file, next.join('\n'))
NODE
}

read_env_value() {
  local file="$1" key="$2"
  grep -m1 "^${key}=" "$file" 2>/dev/null | cut -d'=' -f2- || true
}

is_placeholder_value() {
  local v="$1"
  [[ -z "$v" ]] && return 0
  [[ "$v" == *change-in-production* ]] && return 0
  [[ "$v" == *REPLACE_* ]] && return 0
  return 1
}

# Returns 0 (was/would-be repaired) or 1 (already set — skip).
# In --yes mode, writes the replacement. In --dry-run mode, only counts.
_check_key() {
  local file="$1" key="$2" val="$3"
  local current
  current="$(read_env_value "$file" "$key")"
  if is_placeholder_value "$current"; then
    [[ "$APPLY" == true ]] && replace_env "$file" "$key" "$val"
    return 0
  fi
  return 1
}

# Like _check_key but also treats relative/non-absolute paths as placeholders.
_check_key_path() {
  local file="$1" key="$2" val="$3"
  local current
  current="$(read_env_value "$file" "$key")"
  if is_placeholder_value "$current" || [[ -n "$current" && "$current" != /* ]]; then
    [[ "$APPLY" == true ]] && replace_env "$file" "$key" "$val"
    return 0
  fi
  return 1
}

# For cross-service secrets: returns the first non-placeholder value found across
# all specified "file:KEY" pairs, falling back to the generated value when all
# are placeholders. With --force, always returns the generated (fresh) value.
resolve_cross_service_key() {
  local generated="$1"; shift
  [[ "$FORCE" == true ]] && { printf '%s' "$generated"; return 0; }
  local spec file key val
  for spec in "$@"; do
    file="${spec%%:*}"
    key="${spec##*:}"
    if [[ -f "$file" ]]; then
      val="$(read_env_value "$file" "$key")"
      if ! is_placeholder_value "$val"; then
        printf '%s' "$val"
        return 0
      fi
    fi
  done
  printf '%s' "$generated"
}

# Generate fresh random values (used as fallback when all files still hold placeholders).
_fresh_internal_api_key="$(random_hex 32)"
_fresh_ca_upload_jwt_secret="$(random_hex 64)"
_fresh_backend_jwt_secret="$(random_hex 64)"
_fresh_backend_jwt_refresh_secret="$(random_hex 64)"
_fresh_ca_jwt_secret="$(random_hex 64)"
_fresh_relayer_receipt_key="$(random_hex 64)"
_fresh_router_admin_key="$(random_hex 32)"
_fresh_localhost_relayer_private_key="0x$(random_hex 32)"

# Resolve cross-service secrets: reuse existing non-placeholder values so that
# services which already have real keys are not de-synced by a repair run.
internal_api_key="$(resolve_cross_service_key "$_fresh_internal_api_key" \
  "Ceremonies/TrusteeRouter/.env:INTERNAL_API_KEY" \
  "Ceremonies/Trustees/.env:INTERNAL_API_KEY" \
  "Blockchain/Relayer/.env:INTERNAL_API_KEY" \
  "Backend/.env:INTERNAL_API_KEY" \
  "CA/.env:INTERNAL_API_KEY")"

ca_upload_jwt_secret="$(resolve_cross_service_key "$_fresh_ca_upload_jwt_secret" \
  "Backend/.env:CA_UPLOAD_JWT_SECRET" \
  "CA/.env:CA_UPLOAD_JWT_SECRET")"

backend_jwt_secret="$(resolve_cross_service_key "$_fresh_backend_jwt_secret" \
  "Backend/.env:JWT_SECRET")"
backend_jwt_refresh_secret="$(resolve_cross_service_key "$_fresh_backend_jwt_refresh_secret" \
  "Backend/.env:JWT_REFRESH_SECRET")"
ca_jwt_secret="$(resolve_cross_service_key "$_fresh_ca_jwt_secret" \
  "CA/.env:JWT_SECRET")"
relayer_receipt_key="$(resolve_cross_service_key "$_fresh_relayer_receipt_key" \
  "Blockchain/Relayer/.env:RELAYER_RECEIPT_SIGNING_KEY")"
router_admin_key="$(resolve_cross_service_key "$_fresh_router_admin_key" \
  "Ceremonies/TrusteeRouter/.env:ROUTER_ADMIN_API_KEY")"
localhost_relayer_private_key="$(resolve_cross_service_key "$_fresh_localhost_relayer_private_key" \
  "Blockchain/Relayer/.env:LOCALHOST_RELAYER_PRIVATE_KEY")"

# CA signing keypair: if CA already has a real private key, derive the public key
# from it instead of generating a new pair (keeps Backend and CA in sync).
_ca_private_current="$(read_env_value "CA/.env" "CA_SIGNING_PRIVATE_KEY" 2>/dev/null || true)"
if [[ "$FORCE" != true ]] && ! is_placeholder_value "$_ca_private_current"; then
  ca_signing_private_key="$_ca_private_current"
  ca_signing_public_key="$(CA_PK="$_ca_private_current" node -e "
    const c = require('crypto');
    const pem = process.env.CA_PK.replace(/\\\\n/g, '\n');
    const pub = c.createPublicKey(c.createPrivateKey({ key: pem, format: 'pem' }));
    process.stdout.write(pub.export({ type: 'spki', format: 'pem' }).replace(/\n/g, '\\\\n'));
  ")"
else
  _fresh_ca_keypair_json="$(node -e "const c=require('crypto');const{privateKey,publicKey}=c.generateKeyPairSync('ed25519');process.stdout.write(JSON.stringify({privateKey:privateKey.export({type:'pkcs8',format:'pem'}).replace(/\n/g,'\\\\n'),publicKey:publicKey.export({type:'spki',format:'pem'}).replace(/\n/g,'\\\\n')}))")"
  ca_signing_private_key="$(CA_KEYPAIR_JSON="$_fresh_ca_keypair_json" node -e "process.stdout.write(JSON.parse(process.env.CA_KEYPAIR_JSON).privateKey)")"
  ca_signing_public_key="$(CA_KEYPAIR_JSON="$_fresh_ca_keypair_json" node -e "process.stdout.write(JSON.parse(process.env.CA_KEYPAIR_JSON).publicKey)")"
fi

SOURCES=()
TARGETS=()

while IFS= read -r path; do
  rel="${path#./}"
  [[ "$rel" == config/examples/* ]] && continue
  [[ "$rel" == Blockchain/Blockchain-VPN/common/defaults.env.example ]] && continue
  SOURCES+=("$rel")
  TARGETS+=("${rel%.example}")
done < <(find . -name '*.env.example' \
  -not -path './node_modules/*' \
  -not -path './.git/*' \
  | sort)

SOURCES+=("config/examples/development.local.env.example")
TARGETS+=(".local/development.env")

[[ "$DRY_RUN" == true ]] && printf 'Dry run - files that would be created or have placeholders repaired:\n\n'

created=0
skipped=0

for i in "${!SOURCES[@]}"; do
  src="${SOURCES[$i]}"
  dst="${TARGETS[$i]}"

  if [[ -f "$dst" && "$FORCE" != true ]]; then
    repaired=0
    case "$dst" in
      .local/development.env)
        if grep -q '/absolute/path/to/PTI-Project' "$dst" 2>/dev/null; then
          [[ "$APPLY" == true ]] && sed -i "s|/absolute/path/to/PTI-Project|$ROOT|g" "$dst"
          (( repaired++ )) || true
        fi
        ;;
      Backend/.env)
        _check_key "$dst" JWT_SECRET             "$backend_jwt_secret"         && (( repaired++ )) || true
        _check_key "$dst" JWT_REFRESH_SECRET     "$backend_jwt_refresh_secret" && (( repaired++ )) || true
        _check_key "$dst" CA_UPLOAD_JWT_SECRET   "$ca_upload_jwt_secret"       && (( repaired++ )) || true
        _check_key "$dst" INTERNAL_API_KEY       "$internal_api_key"           && (( repaired++ )) || true
        _check_key "$dst" CA_SIGNING_PUBLIC_KEY  "$ca_signing_public_key"      && (( repaired++ )) || true
        ;;
      CA/.env)
        _check_key "$dst" JWT_SECRET             "$ca_jwt_secret"              && (( repaired++ )) || true
        _check_key "$dst" CA_UPLOAD_JWT_SECRET   "$ca_upload_jwt_secret"       && (( repaired++ )) || true
        _check_key "$dst" INTERNAL_API_KEY       "$internal_api_key"           && (( repaired++ )) || true
        _check_key "$dst" CA_SIGNING_PRIVATE_KEY "$ca_signing_private_key"     && (( repaired++ )) || true
        ;;
      Blockchain/Relayer/.env)
        _check_key      "$dst" INTERNAL_API_KEY              "$internal_api_key"                        && (( repaired++ )) || true
        _check_key_path "$dst" RELAYER_REGISTRY_PATH         "$ROOT/.local/state/relayer/registry.json" && (( repaired++ )) || true
        _check_key      "$dst" LOCALHOST_RELAYER_PRIVATE_KEY "$localhost_relayer_private_key"           && (( repaired++ )) || true
        _check_key      "$dst" RELAYER_RECEIPT_SIGNING_KEY   "$relayer_receipt_key"                    && (( repaired++ )) || true
        ;;
      Ceremonies/TrusteeRouter/.env)
        _check_key "$dst" BACKEND_BASE_URL     "http://127.0.0.1:3000" && (( repaired++ )) || true
        _check_key "$dst" INTERNAL_API_KEY     "$internal_api_key"     && (( repaired++ )) || true
        _check_key "$dst" ROUTER_ADMIN_API_KEY "$router_admin_key"     && (( repaired++ )) || true
        ;;
      Ceremonies/Trustees/.env)
        _check_key "$dst" BACKEND_BASE_URL "http://127.0.0.1:3000" && (( repaired++ )) || true
        _check_key "$dst" INTERNAL_API_KEY "$internal_api_key"     && (( repaired++ )) || true
        ;;
    esac
    if [[ "$repaired" -gt 0 ]]; then
      if [[ "$APPLY" == true ]]; then
        printf '  repair %-60s: %d placeholder(s) replaced\n' "$dst" "$repaired"
      else
        printf '  repair %-60s: %d placeholder(s) (dry-run)\n' "$dst" "$repaired"
      fi
      (( created++ )) || true
    else
      printf '  ok    %s\n' "$dst"
      (( skipped++ )) || true
    fi
    continue
  fi

  if [[ "$DRY_RUN" == true ]]; then
    printf '  copy  %-62s -> %s\n' "$src" "$dst"
    case "$dst" in
      .local/development.env)
        printf '  set   %s: replace workspace path placeholders\n' "$dst" ;;
      Backend/.env)
        printf '  gen   %s: JWT, CA upload, internal API and CA public signing keys\n' "$dst" ;;
      CA/.env)
        printf '  gen   %s: CA JWT, CA upload, internal API and Ed25519 signing keys\n' "$dst" ;;
      Blockchain/Relayer/.env)
        printf '  gen   %s: relayer private key, receipt key and registry path\n' "$dst" ;;
      Ceremonies/TrusteeRouter/.env)
        printf '  gen   %s: router admin key and Backend credentials\n' "$dst" ;;
      Ceremonies/Trustees/.env)
        printf '  set   %s: Backend import credentials\n' "$dst" ;;
    esac
    (( created++ )) || true
    continue
  fi

  mkdir -p "$(dirname "$dst")"
  cp "$src" "$dst"
  printf '  ok    %-62s -> %s\n' "$src" "$dst"

  case "$dst" in
    .local/development.env)
      sed -i "s|/absolute/path/to/PTI-Project|$ROOT|g" "$dst"
      printf '  set   %s: replaced absolute path placeholders\n' "$dst"
      ;;
    Backend/.env)
      replace_env "$dst" JWT_SECRET "$backend_jwt_secret"
      replace_env "$dst" JWT_REFRESH_SECRET "$backend_jwt_refresh_secret"
      replace_env "$dst" CA_UPLOAD_JWT_SECRET "$ca_upload_jwt_secret"
      replace_env "$dst" INTERNAL_API_KEY "$internal_api_key"
      replace_env "$dst" CA_SIGNING_PUBLIC_KEY "$ca_signing_public_key"
      printf '  gen   %s: generated backend runtime secrets\n' "$dst"
      ;;
    CA/.env)
      replace_env "$dst" JWT_SECRET "$ca_jwt_secret"
      replace_env "$dst" CA_UPLOAD_JWT_SECRET "$ca_upload_jwt_secret"
      replace_env "$dst" INTERNAL_API_KEY "$internal_api_key"
      replace_env "$dst" CA_SIGNING_PRIVATE_KEY "$ca_signing_private_key"
      printf '  gen   %s: generated CA runtime secrets\n' "$dst"
      ;;
    Blockchain/Relayer/.env)
      replace_env "$dst" INTERNAL_API_KEY "$internal_api_key"
      replace_env "$dst" RELAYER_REGISTRY_PATH "$ROOT/.local/state/relayer/registry.json"
      replace_env "$dst" LOCALHOST_RELAYER_PRIVATE_KEY "$localhost_relayer_private_key"
      replace_env "$dst" RELAYER_RECEIPT_SIGNING_KEY "$relayer_receipt_key"
      printf '  gen   %s: generated relayer runtime secrets\n' "$dst"
      ;;
    Ceremonies/TrusteeRouter/.env)
      replace_env "$dst" BACKEND_BASE_URL "http://127.0.0.1:3000"
      replace_env "$dst" INTERNAL_API_KEY "$internal_api_key"
      replace_env "$dst" ROUTER_ADMIN_API_KEY "$router_admin_key"
      replace_env "$dst" ROUTER_REQUIRE_ADMIN_AUTH "false"
      printf '  gen   %s: generated TrusteeRouter runtime secrets\n' "$dst"
      ;;
    Ceremonies/Trustees/.env)
      replace_env "$dst" BACKEND_BASE_URL "http://127.0.0.1:3000"
      replace_env "$dst" INTERNAL_API_KEY "$internal_api_key"
      printf '  set   %s: configured Backend import credentials\n' "$dst"
      ;;
  esac

  (( created++ )) || true
done

printf '\n'

if [[ "$DRY_RUN" == true ]]; then
  printf '%d file(s) would be created or repaired, %d already up-to-date.\n' "$created" "$skipped"
  printf 'Run with --yes to apply. Use --force only after an intentional clean/reset.\n'
else
  printf '%d file(s) created or repaired, %d already up-to-date.\n' "$created" "$skipped"
  if [[ "$created" -gt 0 ]]; then
    printf '\nNext: validate the config before starting services.\n'
    printf '  npm run pti -- config-validate --config .local/development.env\n'
  fi
fi

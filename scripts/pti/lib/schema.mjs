// Per-mode config schema. Pure data + tiny validator. No external deps.
//
// Each mode lists required keys and forbidden keys. Each key has a kind that
// drives validation: 'string', 'int', 'enum:a|b|c', 'absPath', 'url', 'cidr',
// 'ipv4', 'hex', 'bool'. Optional keys are listed in `optional`.

export const MODES = [
  'development-local',
  'ci',
  'staging',
  'production-isego',
  'external-operator',
  'audit',
]

const COMMON_REQUIRED = {
  PTI_MODE: { kind: 'enum:development-local|ci|staging|production-isego|external-operator|audit' },
  PTI_WORKSPACE_ROOT: { kind: 'absPath' },
  PTI_STATE_DIR: { kind: 'absPath' },
  PTI_LOG_DIR: { kind: 'absPath' },
}

const COMMON_OPTIONAL = {
  PTI_AUDIT_LOG: { kind: 'absPath' },
}

const LOCAL_DEMO_KEYS = {
  PTI_RUN_ID: { kind: 'string' },
  PTI_RUN_DIR: { kind: 'absPath' },
  PTI_SCENARIO: { kind: 'string' },
  PTI_TRUSTEES: { kind: 'csv' },
  PTI_THRESHOLD: { kind: 'int' },
  PTI_CENSUS: { kind: 'absPath' },
}

const SERVICES_BASE_KEYS = {
  BACKEND_BASE_URL: { kind: 'url' },
  TRUSTEE_DATA_DIR: { kind: 'absPath' },
}

const SERVICE_FILE_KEYS = {
  BACKEND_ENV_FILE: { kind: 'absPath' },
  TRUSTEE_ROUTER_ENV_FILE: { kind: 'absPath' },
  RELAYER_REGISTRY_PATH: { kind: 'absPath' },
  RELAYER_PID_FILE: { kind: 'absPath' },
  ARCHIVE_DIR: { kind: 'absPath' },
}

const DEV_SERVICE_KEYS = {
  BACKEND_PORT: { kind: 'int' },
  ...SERVICE_FILE_KEYS,
}

const TRUSTEE_ROUTER_KEYS = {
  TRUSTEE_ROUTER_PUBLIC_HOST: { kind: 'string' },
  TRUSTEE_ROUTER_ADMIN_HOST: { kind: 'string' },
  TRUSTEE_ROUTER_HTTP_PORT: { kind: 'int' },
  TRUSTEE_ROUTER_WS_PORT: { kind: 'int' },
}

const CEREMONY_KEYS = {
  DKG_RELAY_PORT: { kind: 'int' },
  DKG_THRESHOLD: { kind: 'int' },
  DKG_TRUSTEE_IDS: { kind: 'csv' },
  CEREMONY_TRUSTEE_ID: { kind: 'string' },
  ISEGO_TRUSTEE_SOURCE_IP: { kind: 'ipv4' },
  RELAY_PUBLIC_HOST: { kind: 'string' },
  RELAY_DEV_SKIP_IP_AUTH: { kind: 'bool' },
  CEREMONIES_INSECURE: { kind: 'bool' },
  TRUSTEE_ROUTER_URL: { kind: 'wsurl' },
}

const BLOCKCHAIN_OPS_KEYS = {
  CHAIN_REF: { kind: 'string' },
  CHAIN_ID: { kind: 'int' },
  RPC_URL: { kind: 'url' },
  RELAYER_ADMIN_URL: { kind: 'url' },
  INTERNAL_API_KEY: { kind: 'string' },
}

const BLOCKCHAIN_RUNTIME_KEYS = {
  BESU_IMAGE: { kind: 'string' },
  BESU_DOCKER_USER: { kind: 'string' },
  BESU_BASE_DATA_DIR: { kind: 'absPath' },
  BESU_RPC_HTTP_PORT: { kind: 'int' },
  BESU_LOG_LEVEL: { kind: 'enum:DEBUG|INFO|WARN|ERROR' },
  DOCKER_LOG_MAX_SIZE: { kind: 'string' },
  DOCKER_LOG_MAX_FILE: { kind: 'int' },
}

const ISEGO_BLOCKCHAIN_KEYS = {
  RPC_P2P_PORT: { kind: 'int' },
  VALIDATOR_ISEGO1_P2P_PORT: { kind: 'int' },
  VALIDATOR_ISEGO2_P2P_PORT: { kind: 'int' },
  VALIDATOR_EMPRESA_P2P_PORT: { kind: 'int' },
  VALIDATOR_AUDITORA_P2P_PORT: { kind: 'int' },
  QBFT_BLOCK_PERIOD_SECONDS: { kind: 'int' },
  QBFT_EMPTY_BLOCK_PERIOD_SECONDS: { kind: 'optionalInt' },
  QBFT_EPOCH_LENGTH: { kind: 'int' },
  QBFT_REQUEST_TIMEOUT_SECONDS: { kind: 'int' },
  DEFAULT_GAS_LIMIT: { kind: 'string' },
  MIN_GAS_PRICE: { kind: 'int' },
}

const WIREGUARD_BASE_KEYS = {
  WIREGUARD_INTERFACE: { kind: 'string' },
  WIREGUARD_PORT: { kind: 'int' },
  WIREGUARD_SUBNET: { kind: 'cidr' },
  WIREGUARD_CIDR_PREFIX: { kind: 'int' },
  WIREGUARD_KEEPALIVE: { kind: 'int' },
}

const ISEGO_WIREGUARD_KEYS = {
  ISEGO_WG_IP: { kind: 'ipv4' },
  ISEGO_WG_ENDPOINT: { kind: 'string' },
  EMPRESA_WG_IP: { kind: 'ipv4' },
  AUDITORA_WG_IP: { kind: 'ipv4' },
}

const EXTERNAL_OPERATOR_KEYS = {
  EXTERNAL_ROLE: { kind: 'enum:empresa|auditora' },
  EXTERNAL_WG_IP: { kind: 'ipv4' },
  EXTERNAL_WG_ENDPOINT: { kind: 'string' },
}

const DEVELOPMENT_REQUIRED = {
  ...COMMON_REQUIRED,
  ...SERVICES_BASE_KEYS,
  ...DEV_SERVICE_KEYS,
  ...TRUSTEE_ROUTER_KEYS,
  ...BLOCKCHAIN_RUNTIME_KEYS,
  ...ISEGO_BLOCKCHAIN_KEYS,
  ...BLOCKCHAIN_OPS_KEYS,
  ...WIREGUARD_BASE_KEYS,
  ...ISEGO_WIREGUARD_KEYS,
  TRUSTEE_ROUTER_URL: CEREMONY_KEYS.TRUSTEE_ROUTER_URL,
  DKG_RELAY_PORT: CEREMONY_KEYS.DKG_RELAY_PORT,
  DKG_THRESHOLD: CEREMONY_KEYS.DKG_THRESHOLD,
  DKG_TRUSTEE_IDS: CEREMONY_KEYS.DKG_TRUSTEE_IDS,
  ISEGO_TRUSTEE_SOURCE_IP: CEREMONY_KEYS.ISEGO_TRUSTEE_SOURCE_IP,
  RELAY_PUBLIC_HOST: CEREMONY_KEYS.RELAY_PUBLIC_HOST,
  RELAY_DEV_SKIP_IP_AUTH: CEREMONY_KEYS.RELAY_DEV_SKIP_IP_AUTH,
  CEREMONIES_INSECURE: CEREMONY_KEYS.CEREMONIES_INSECURE,
}

const ISEGO_REQUIRED = {
  ...COMMON_REQUIRED,
  ...SERVICES_BASE_KEYS,
  ...SERVICE_FILE_KEYS,
  ...TRUSTEE_ROUTER_KEYS,
  ...BLOCKCHAIN_RUNTIME_KEYS,
  ...ISEGO_BLOCKCHAIN_KEYS,
  ...BLOCKCHAIN_OPS_KEYS,
  ...WIREGUARD_BASE_KEYS,
  ...ISEGO_WIREGUARD_KEYS,
  DKG_RELAY_PORT: CEREMONY_KEYS.DKG_RELAY_PORT,
  DKG_THRESHOLD: CEREMONY_KEYS.DKG_THRESHOLD,
  DKG_TRUSTEE_IDS: CEREMONY_KEYS.DKG_TRUSTEE_IDS,
  ISEGO_TRUSTEE_SOURCE_IP: CEREMONY_KEYS.ISEGO_TRUSTEE_SOURCE_IP,
  RELAY_PUBLIC_HOST: CEREMONY_KEYS.RELAY_PUBLIC_HOST,
  RELAY_DEV_SKIP_IP_AUTH: CEREMONY_KEYS.RELAY_DEV_SKIP_IP_AUTH,
}

const EXTERNAL_REQUIRED = {
  ...COMMON_REQUIRED,
  ...SERVICES_BASE_KEYS,
  ...BLOCKCHAIN_RUNTIME_KEYS,
  ...WIREGUARD_BASE_KEYS,
  ...EXTERNAL_OPERATOR_KEYS,
  CEREMONY_TRUSTEE_ID: CEREMONY_KEYS.CEREMONY_TRUSTEE_ID,
  TRUSTEE_ROUTER_URL: CEREMONY_KEYS.TRUSTEE_ROUTER_URL,
}

export const SCHEMA_BY_MODE = {
  'development-local': {
    required: DEVELOPMENT_REQUIRED,
    optional: {
      ...COMMON_OPTIONAL,
      ...LOCAL_DEMO_KEYS,
    },
    forbidden: [],
    allowPlaceholders: true,
  },
  ci: {
    required: { ...COMMON_REQUIRED },
    optional: {
      ...COMMON_OPTIONAL,
      ...SERVICES_BASE_KEYS,
      ...DEV_SERVICE_KEYS,
      ...TRUSTEE_ROUTER_KEYS,
      ...BLOCKCHAIN_RUNTIME_KEYS,
      ...ISEGO_BLOCKCHAIN_KEYS,
      ...WIREGUARD_BASE_KEYS,
      ...ISEGO_WIREGUARD_KEYS,
    },
    forbidden: [],
    allowPlaceholders: true,
  },
  staging: {
    required: {
      ...ISEGO_REQUIRED,
      PTI_AUDIT_LOG: COMMON_OPTIONAL.PTI_AUDIT_LOG,
    },
    optional: {},
    forbidden: [],
    allowPlaceholders: false,
  },
  'production-isego': {
    required: {
      ...ISEGO_REQUIRED,
      PTI_AUDIT_LOG: COMMON_OPTIONAL.PTI_AUDIT_LOG,
    },
    optional: {},
    forbidden: [],
    allowPlaceholders: false,
  },
  'external-operator': {
    required: EXTERNAL_REQUIRED,
    optional: {
      ...COMMON_OPTIONAL,
    },
    forbidden: [],
    allowPlaceholders: false,
  },
  audit: {
    required: { ...COMMON_REQUIRED },
    optional: {
      ...COMMON_OPTIONAL,
    },
    forbidden: [],
    allowPlaceholders: false,
  },
}

const PLACEHOLDER = /^(REPLACE_ME|<.*>|\/absolute\/path)|replace[_-]?me|change[_-]?me|todo|(^|[./])example\.com(?::|\/|$)|\.example\.com(?::|\/|$)/i

function checkKind(kind, value) {
  if (kind === 'optionalInt') return value === '' || /^-?\d+$/.test(String(value)) ? null : 'must be empty or an integer'
  if (kind.startsWith('enum:')) {
    const allowed = kind.slice('enum:'.length).split('|')
    return allowed.includes(value) ? null : `must be one of ${allowed.join(', ')}`
  }
  if (kind === 'string') return typeof value === 'string' && value.length > 0 ? null : 'must be a non-empty string'
  if (kind === 'int') return /^-?\d+$/.test(String(value)) ? null : 'must be an integer'
  if (kind === 'bool') return ['0', '1', 'true', 'false'].includes(String(value)) ? null : 'must be boolean (0|1|true|false)'
  if (kind === 'absPath') return String(value).startsWith('/') ? null : 'must be an absolute path'
  if (kind === 'url') return /^https?:\/\//.test(String(value)) ? null : 'must be an http(s) URL'
  if (kind === 'wsurl') return /^wss?:\/\//.test(String(value)) ? null : 'must be a ws(s) URL'
  if (kind === 'cidr') return /^\d{1,3}(\.\d{1,3}){3}\/\d{1,2}$/.test(String(value)) ? null : 'must be a CIDR (e.g. 10.10.0.0/24)'
  if (kind === 'ipv4') return /^\d{1,3}(\.\d{1,3}){3}$/.test(String(value)) ? null : 'must be an IPv4 address'
  if (kind === 'hex') return /^0x[0-9a-fA-F]+$/.test(String(value)) ? null : 'must be a 0x-hex string'
  if (kind === 'csv') return String(value).split(',').every((entry) => entry.trim().length > 0) ? null : 'must be a comma-separated list'
  return null
}

export function validate(env, { mode, allowPlaceholders } = {}) {
  const issues = []
  const declaredMode = mode ?? env.PTI_MODE
  if (!declaredMode || !MODES.includes(declaredMode)) {
    return { ok: false, issues: [{ key: 'PTI_MODE', message: `must be one of ${MODES.join(', ')}` }] }
  }
  const schema = SCHEMA_BY_MODE[declaredMode]
  const allowPh = allowPlaceholders ?? schema.allowPlaceholders

  if (env.PTI_MODE && env.PTI_MODE !== declaredMode) {
    issues.push({ key: 'PTI_MODE', message: `does not match requested mode (${declaredMode})` })
  }

  for (const [key, spec] of Object.entries(schema.required)) {
    const value = env[key]
    if (value == null || (value === '' && spec.kind !== 'optionalInt')) {
      issues.push({ key, message: 'required but missing' })
      continue
    }
    if (PLACEHOLDER.test(String(value))) {
      if (!allowPh) issues.push({ key, message: `placeholder value not allowed in mode ${declaredMode}` })
      continue
    }
    const err = checkKind(spec.kind, value)
    if (err) issues.push({ key, message: err })
  }

  for (const [key, spec] of Object.entries(schema.optional)) {
    const value = env[key]
    if (value == null || value === '') continue
    if (PLACEHOLDER.test(String(value))) {
      if (!allowPh) issues.push({ key, message: `placeholder value not allowed in mode ${declaredMode}` })
      continue
    }
    const err = checkKind(spec.kind, value)
    if (err) issues.push({ key, message: err })
  }

  const known = new Set([
    ...Object.keys(schema.required),
    ...Object.keys(schema.optional),
    ...schema.forbidden,
  ])
  for (const key of Object.keys(env).sort()) {
    if (!known.has(key)) {
      issues.push({ key, message: `unknown key for mode ${declaredMode}` })
    }
  }

  for (const key of schema.forbidden) {
    if (env[key] != null && env[key] !== '') {
      issues.push({ key, message: `must not be set in mode ${declaredMode}` })
    }
  }

  return { ok: issues.length === 0, issues, mode: declaredMode }
}

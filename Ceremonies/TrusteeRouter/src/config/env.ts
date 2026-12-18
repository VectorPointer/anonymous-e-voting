import dotenv from 'dotenv'
import { ConfigurationMissingError } from '../domain/errors.js'

dotenv.config()

export interface RouterEnv {
  readonly httpPort: number
  readonly wsPort: number
  readonly dataDir: string
  readonly backendBaseUrl: string | null
  readonly internalApiKey: string | null
  readonly reconnectGraceMs: number
  readonly adminApiKey: string | null
  readonly trustProxy: number
  readonly wsHeartbeatMs: number
  readonly wsMaxPayloadBytes: number
  readonly wsAllowedOrigins: string[] | null
}

function requirePositiveInteger(name: string, fallback: number): number {
  const raw = process.env[name] ?? String(fallback)
  const parsed = Number(raw)
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new ConfigurationMissingError(`${name} must be a positive integer`)
  }
  return parsed
}

function requireNonNegativeInteger(name: string, fallback: number): number {
  const raw = process.env[name] ?? String(fallback)
  const parsed = Number(raw)
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new ConfigurationMissingError(`${name} must be a non-negative integer`)
  }
  return parsed
}

function optionalString(name: string): string | null {
  const value = process.env[name]?.trim()
  return value && value.length > 0 ? value : null
}

function optionalCsv(name: string): string[] | null {
  const value = optionalString(name)
  if (!value) return null
  const items = value.split(',').map((item) => item.trim()).filter((item) => item.length > 0)
  return items.length > 0 ? items : null
}

export function loadEnv(): RouterEnv {
  const backendBaseUrl = optionalString('BACKEND_BASE_URL')
  const internalApiKey = optionalString('INTERNAL_API_KEY')
  if ((backendBaseUrl === null) !== (internalApiKey === null)) {
    throw new ConfigurationMissingError('BACKEND_BASE_URL and INTERNAL_API_KEY must be configured together')
  }

  const adminApiKey = optionalString('ROUTER_ADMIN_API_KEY')
  const requireAdminAuth = (process.env.ROUTER_REQUIRE_ADMIN_AUTH ?? 'true').trim().toLowerCase() !== 'false'
  if (requireAdminAuth && adminApiKey === null) {
    throw new ConfigurationMissingError(
      'ROUTER_ADMIN_API_KEY is required (set ROUTER_REQUIRE_ADMIN_AUTH=false only for local development)',
    )
  }

  return {
    httpPort: requirePositiveInteger('ROUTER_HTTP_PORT', 5001),
    wsPort: requirePositiveInteger('ROUTER_WS_PORT', 8080),
    dataDir: process.env.ROUTER_DATA_DIR ?? './data',
    backendBaseUrl,
    internalApiKey,
    reconnectGraceMs: requirePositiveInteger('RECONNECT_GRACE_MS', 30_000),
    adminApiKey,
    trustProxy: requireNonNegativeInteger('ROUTER_TRUST_PROXY_HOPS', 0),
    wsHeartbeatMs: requirePositiveInteger('ROUTER_WS_HEARTBEAT_MS', 25_000),
    wsMaxPayloadBytes: requirePositiveInteger('ROUTER_WS_MAX_PAYLOAD_BYTES', 1 * 1024 * 1024),
    wsAllowedOrigins: optionalCsv('ROUTER_WS_ALLOWED_ORIGINS'),
  }
}

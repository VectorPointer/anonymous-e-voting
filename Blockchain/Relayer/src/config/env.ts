import { readFileSync } from 'node:fs'
import dotenv from 'dotenv'
import { ConfigurationMissingError } from '../domain/errors.js'

// Initial parse of the configured .env file at import time. The dev
// wrapper passes DOTENV_CONFIG_PATH explicitly; production normally
// injects real environment variables and does not rely on dotenv.
dotenv.config({ path: process.env.DOTENV_CONFIG_PATH ?? '.env' })

// Keys we mirror exactly from the .env file at runtime. Keys
// left off this list (DATABASE_URL, RELAYER_RECEIPT_SIGNING_KEY, PORT)
// are deliberately immutable after boot: changing them requires a
// real restart because they are wired into resources (DB pool, HTTP
// listener, receipt signer) whose identity must stay stable.
const HOT_RELOADABLE_KEYS = [
  'RELAYER_REGISTRY_PATH',
] as const

export function reloadEnvFile(refreshIfPresent: readonly string[] = []): void {
  const path = process.env.DOTENV_CONFIG_PATH ?? '.env'
  let raw: string
  try {
    raw = readFileSync(path, 'utf8')
  } catch (error) {
    throw new ConfigurationMissingError(
      `Cannot re-read env file at ${path}: ${error instanceof Error ? error.message : String(error)}`,
    )
  }

  const parsed = dotenv.parse(raw)
  for (const key of HOT_RELOADABLE_KEYS) {
    if (Object.prototype.hasOwnProperty.call(parsed, key)) {
      process.env[key] = parsed[key] ?? ''
    } else {
      delete process.env[key]
    }
  }
  // Secret refs are registry-owned (`env:NAME`). Refresh them if the
  // local .env file provides a value, but do not delete externally
  // injected env vars when they are absent from the file.
  for (const key of new Set(refreshIfPresent)) {
    if (Object.prototype.hasOwnProperty.call(parsed, key)) {
      process.env[key] = parsed[key] ?? ''
    }
  }
}

export interface RelayerEnv {
  readonly port: number
  readonly databaseUrl: string
  readonly registryPath: string
  readonly backendBaseUrl: string
  readonly internalApiKey: string
  readonly receiptSigningKey: string
  readonly corsOrigin: string | null
}

function requireString(name: string): string {
  const value = process.env[name]
  if (typeof value !== 'string' || value.length === 0) {
    throw new ConfigurationMissingError(`${name} is not set`)
  }
  return value
}

function requirePositiveInteger(name: string, fallback: number): number {
  const raw = process.env[name] ?? String(fallback)
  const parsed = Number(raw)
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new ConfigurationMissingError(`${name} must be a positive integer`)
  }
  return parsed
}

export function loadEnv(): RelayerEnv {
  const registryPath = requireString('RELAYER_REGISTRY_PATH')
  const backendBaseUrl = requireString('BACKEND_BASE_URL').replace(/\/$/, '')
  const rawCorsOrigin = process.env.RELAYER_CORS_ORIGIN ?? ''

  return {
    port: requirePositiveInteger('PORT', 4001),
    databaseUrl: requireString('DATABASE_URL'),
    registryPath,
    backendBaseUrl,
    internalApiKey: requireString('INTERNAL_API_KEY'),
    receiptSigningKey: requireString('RELAYER_RECEIPT_SIGNING_KEY'),
    corsOrigin: rawCorsOrigin.trim() || null,
  }
}

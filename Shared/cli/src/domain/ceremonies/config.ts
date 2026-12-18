// Typed configuration for ceremonies operations (P24).
// Parsed from PTI config env-file; validation enforced per mode.
//
// Naming per P01: portalElectionId (portal UUID), protocolElectionId (DKG id).
// No silent defaults for secrets, election IDs, URLs, trustee IDs.

import { ValidationError, envValue, envValueOr } from '../../core/index.ts'
import type { EnvMap } from '../../core/env-file.ts'
import type { PtiMode } from '../../core/mode.ts'
import { resolveCeremonyTransportPolicy } from './transport.ts'

export interface CeremoniesConfig {
  // Election identity
  readonly portalElectionId: string

  // Coordinator URLs (ISEGO-side)
  readonly backendBaseUrl: string
  readonly routerAdminUrl: string   // HTTP admin, e.g. http://127.0.0.1:5001
  readonly routerPublicHost: string // Public hostname trustees connect to
  readonly routerWsPort: number     // TrusteeRouter public WS port
  readonly relayPublicHost: string  // DKG relay hostname
  readonly relayPort: number        // DKG relay WS port

  // Ceremony parameters
  readonly trusteeIds: readonly string[]
  readonly threshold: number
  readonly trusteeIps: readonly string[]

  // Security
  readonly checkpointPassphrase: string | null  // Required in non-dev modes
  readonly insecureLocalhost: boolean           // Only true in development-local / ci

  // Storage
  readonly dataDir: string
}

const PROD_MODES: readonly PtiMode[] = ['production-isego', 'external-operator']

export function parseCeremoniesConfig(
  env: EnvMap,
  mode: PtiMode,
  portalElectionId: string,
): CeremoniesConfig {
  if (!portalElectionId) {
    throw new ValidationError('portalElectionId is required (pass --confirm-election-id <uuid>)')
  }

  const backendBaseUrl = envValue(env, 'BACKEND_BASE_URL')
  const routerAdminUrl = envValueOr(env, 'ROUTER_ADMIN_URL', 'http://127.0.0.1:5001')
  const routerPublicHost = env.ROUTER_PUBLIC_HOST ?? env.TRUSTEE_ROUTER_PUBLIC_HOST ?? ''
  const routerWsPortRaw = env.ROUTER_WS_PORT
    ?? env.TRUSTEE_ROUTER_WS_PORT
    ?? '8090'
  const routerWsPort = Number(routerWsPortRaw)
  if (!Number.isInteger(routerWsPort) || routerWsPort < 1 || routerWsPort > 65535) {
    throw new ValidationError(`ROUTER_WS_PORT must be a valid port number, got "${routerWsPortRaw}"`)
  }

  const relayPortRaw = env.DKG_RELAY_PORT
    ?? (mode === 'development-local' || mode === 'ci' ? '8080' : '8090')
  const relayPort = Number(relayPortRaw)
  if (!Number.isInteger(relayPort) || relayPort < 1 || relayPort > 65535) {
    throw new ValidationError(`DKG_RELAY_PORT must be a valid port number, got "${relayPortRaw}"`)
  }

  const relayPublicHost = env.RELAY_PUBLIC_HOST ?? ''
  if (PROD_MODES.includes(mode) && !relayPublicHost) {
    throw new ValidationError(`RELAY_PUBLIC_HOST is required in mode ${mode}`)
  }
  if (PROD_MODES.includes(mode) && !routerPublicHost) {
    throw new ValidationError(`ROUTER_PUBLIC_HOST is required in mode ${mode}`)
  }

  const trusteeIdsRaw = envValueOr(env, 'PTI_TRUSTEES', '')
  if (!trusteeIdsRaw) {
    throw new ValidationError('PTI_TRUSTEES is required (comma-separated trustee IDs)')
  }
  const trusteeIds = trusteeIdsRaw.split(',').map((s) => s.trim()).filter(Boolean)
  if (trusteeIds.length < 2) {
    throw new ValidationError(`PTI_TRUSTEES must list at least 2 trustees, got: "${trusteeIdsRaw}"`)
  }

  const thresholdRaw = envValue(env, 'PTI_THRESHOLD')
  const threshold = Number(thresholdRaw)
  if (!Number.isInteger(threshold) || threshold < 1 || threshold > trusteeIds.length) {
    throw new ValidationError(
      `PTI_THRESHOLD must be 1..${trusteeIds.length}, got "${thresholdRaw}"`,
    )
  }

  const trusteeIpsRaw = envValueOr(env, 'TRUSTEE_IPS', '')
  if (PROD_MODES.includes(mode) && !trusteeIpsRaw) {
    throw new ValidationError(`TRUSTEE_IPS is required in mode ${mode}`)
  }
  const trusteeIps = trusteeIpsRaw
    ? trusteeIpsRaw.split(',').map((s) => s.trim()).filter(Boolean)
    : trusteeIds.map(() => '127.0.0.1')
  if (trusteeIps.length !== trusteeIds.length) {
    throw new ValidationError(
      `TRUSTEE_IPS must list ${trusteeIds.length} IPs to match PTI_TRUSTEES, got ${trusteeIps.length}`,
    )
  }

  const checkpointPassphrase = env.CHECKPOINT_PASSPHRASE ?? null
  if (PROD_MODES.includes(mode) && !checkpointPassphrase) {
    throw new ValidationError(
      `CHECKPOINT_PASSPHRASE is required in mode ${mode} (P09 mandates encrypted trustee state)`,
    )
  }

  const insecureRequested = env.CEREMONIES_INSECURE === '1' || env.CEREMONIES_INSECURE === 'true'

  const { insecureLocalhost } = resolveCeremonyTransportPolicy({
    mode,
    backendBaseUrl,
    routerAdminUrl,
    routerPublicHost,
    relayPublicHost,
    insecureRequested,
  })

  const dataDir = envValueOr(env, 'TRUSTEES_DATA_DIR', '.local/trustees')

  return {
    portalElectionId,
    backendBaseUrl,
    routerAdminUrl,
    routerPublicHost,
    routerWsPort,
    relayPublicHost,
    relayPort,
    trusteeIds,
    threshold,
    trusteeIps,
    checkpointPassphrase,
    insecureLocalhost,
    dataDir,
  }
}

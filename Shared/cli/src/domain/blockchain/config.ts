// Typed configuration for blockchain operations (P24).
// Parsed from PTI config env-file; validation enforced per mode.
//
// Naming per P01:
//   portalElectionId  — UUID from the portal (confirms user intent)
//   protocolElectionId — cryptographic identifier produced by DKG
//   chainRef           — operational chain name (e.g. premium-<uuid>)
//   chainId            — EVM chain ID integer
// No silent defaults for election IDs, RPC URLs, chain IDs or secrets.

import { ValidationError, envValue, envValueOr } from '../../core/index.ts'
import type { EnvMap } from '../../core/env-file.ts'
import type { PtiMode } from '../../core/mode.ts'

export interface BlockchainConfig {
  // Election identity
  readonly portalElectionId: string
  readonly chainRef: string       // operational chain name
  readonly chainId: number        // EVM integer
  readonly networkName: string

  // Connectivity
  readonly rpcUrl: string
  readonly relayerAdminUrl: string
  readonly backendBaseUrl: string

  // Storage
  readonly besuDataDir: string    // base directory for validator node data
  readonly besuStorageRoot: string
  readonly chainDataDir: string
  readonly minFreeDiskBytes: number
  readonly chainDataRetentionPolicy: string

  // Runtime limits
  readonly dockerMemoryLimit: string | null
  readonly dockerLogMaxSize: string
  readonly dockerLogMaxFile: number
  readonly emptyBlockPeriodSeconds: number | null

  // Topology
  readonly validatorCount: number
  readonly nodeRoles: readonly string[]

  // Deployment artifacts path
  readonly deploymentsDir: string
}

const PROD_MODES: readonly PtiMode[] = ['production-isego', 'external-operator']

export const CANONICAL_BESU_NODE_ROLES = Object.freeze([
  'rpc',
  'validator-isego-1',
  'validator-isego-2',
  'validator-empresa',
  'validator-auditora',
])

export function parseBlockchainConfig(
  env: EnvMap,
  mode: PtiMode,
  portalElectionId: string,
): BlockchainConfig {
  if (!portalElectionId) {
    throw new ValidationError('portalElectionId is required (pass --confirm-election-id <uuid>)')
  }

  const chainRef = envValue(env, 'CHAIN_REF')
  const chainIdRaw = envValue(env, 'CHAIN_ID')
  const chainId = Number(chainIdRaw)
  if (!Number.isInteger(chainId) || chainId < 1) {
    throw new ValidationError(`CHAIN_ID must be a positive integer, got "${chainIdRaw}"`)
  }

  const networkName = envValueOr(env, 'NETWORK_NAME', chainRef)
  const rpcUrl = envValue(env, 'RPC_URL')
  const relayerAdminUrl = envValue(env, 'RELAYER_ADMIN_URL')
  const backendBaseUrl = envValue(env, 'BACKEND_BASE_URL')

  if (PROD_MODES.includes(mode)) {
    if (!rpcUrl.startsWith('https://')) {
      throw new ValidationError(`RPC_URL must use https:// in mode ${mode}, got "${rpcUrl}"`)
    }
    if (!relayerAdminUrl.startsWith('https://')) {
      throw new ValidationError(
        `RELAYER_ADMIN_URL must use https:// in mode ${mode}, got "${relayerAdminUrl}"`,
      )
    }
  }

  const besuDataDir = envValue(env, 'BESU_BASE_DATA_DIR')
  if (PROD_MODES.includes(mode)) {
    if (!besuDataDir.startsWith('/')) {
      throw new ValidationError(`BESU_BASE_DATA_DIR must be an absolute persistent path in mode ${mode}`)
    }
    if (besuDataDir === '/tmp' || besuDataDir.startsWith('/tmp/') || besuDataDir.startsWith('/var/tmp/')) {
      throw new ValidationError(`BESU_BASE_DATA_DIR must not use temporary storage in mode ${mode}`)
    }
  }

  const besuStorageRoot = `${besuDataDir}/chains`
  const chainDataDir = `${besuStorageRoot}/${chainRef}`

  const minFreeDiskBytesRaw = envValueOr(env, 'BESU_MIN_FREE_DISK_BYTES', '1073741824')
  const minFreeDiskBytes = Number(minFreeDiskBytesRaw)
  if (!Number.isInteger(minFreeDiskBytes) || minFreeDiskBytes < 0) {
    throw new ValidationError(`BESU_MIN_FREE_DISK_BYTES must be a non-negative integer, got "${minFreeDiskBytesRaw}"`)
  }

  const chainDataRetentionPolicy = envValueOr(env, 'CHAIN_DATA_RETENTION_POLICY', 'archive-before-purge')
  const dockerMemoryLimit = envValueOr(env, 'BESU_DOCKER_MEMORY_LIMIT', '') || null
  const dockerLogMaxSize = envValueOr(env, 'DOCKER_LOG_MAX_SIZE', '50m')
  const dockerLogMaxFileRaw = envValueOr(env, 'DOCKER_LOG_MAX_FILE', '5')
  const dockerLogMaxFile = Number(dockerLogMaxFileRaw)
  if (!Number.isInteger(dockerLogMaxFile) || dockerLogMaxFile < 1) {
    throw new ValidationError(`DOCKER_LOG_MAX_FILE must be a positive integer, got "${dockerLogMaxFileRaw}"`)
  }

  const emptyBlockPeriodRaw = envValueOr(env, 'QBFT_EMPTY_BLOCK_PERIOD_SECONDS', '')
  const emptyBlockPeriodSeconds = emptyBlockPeriodRaw === '' ? null : Number(emptyBlockPeriodRaw)
  if (emptyBlockPeriodSeconds !== null && (!Number.isInteger(emptyBlockPeriodSeconds) || emptyBlockPeriodSeconds < 1)) {
    throw new ValidationError(
      `QBFT_EMPTY_BLOCK_PERIOD_SECONDS must be empty or a positive integer, got "${emptyBlockPeriodRaw}"`,
    )
  }

  const validatorCountRaw = envValueOr(env, 'VALIDATOR_COUNT', '4')
  const validatorCount = Number(validatorCountRaw)
  if (!Number.isInteger(validatorCount) || validatorCount < 1) {
    throw new ValidationError(`VALIDATOR_COUNT must be a positive integer, got "${validatorCountRaw}"`)
  }

  const deploymentsDir = envValueOr(env, 'DEPLOYMENTS_DIR', '.local/deployments')

  return {
    portalElectionId,
    chainRef,
    chainId,
    networkName,
    rpcUrl,
    relayerAdminUrl,
    backendBaseUrl,
    besuDataDir,
    besuStorageRoot,
    chainDataDir,
    minFreeDiskBytes,
    chainDataRetentionPolicy,
    dockerMemoryLimit,
    dockerLogMaxSize,
    dockerLogMaxFile,
    emptyBlockPeriodSeconds,
    validatorCount,
    nodeRoles: CANONICAL_BESU_NODE_ROLES,
    deploymentsDir,
  }
}

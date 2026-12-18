import type { ChainTier } from '../../../../Shared/crypto/contracts.js'
export type { ChainTier } from '../../../../Shared/crypto/contracts.js'

/**
 * Cross-cutting domain types for the multi-network relayer runtime.
 *
 * `chainRef` is the operational identity of a blockchain network as
 * declared in the registry. `chainId` is the EVM safety property; two
 * different `chainRef`s can in theory share a `chainId` (e.g. forks),
 * but they are never collapsed inside the relayer because operational
 * concerns — RPC URL, signer key, health, backoff — belong to the ref,
 * not to the EVM number.
 */
export type ChainRef = string

export interface ChainConfig {
  readonly chainRef: ChainRef
  readonly tier: ChainTier
  readonly chainId: number
  readonly rpcUrl: string
  /**
   * Reference to the relayer signer key for this chain (e.g. `env:FREE_RELAYER_PRIVATE_KEY`).
   * Resolved at runtime by a `SecretResolver`; never persisted in plain text.
   */
  readonly relayerKeyRef: string
}

/**
 * Election configuration fetched from Backend at vote-submission time.
 * The Relayer no longer stores election metadata in the local registry;
 * Backend is the authoritative source.
 */
export interface ElectionConfig {
  readonly portalElectionId: string
  readonly state: string
  readonly chainRef: ChainRef
  readonly electionAddress: string
  /** EVM chain ID. Runtime selection is keyed by chainRef and validated against this ID. */
  readonly chainId: number
  readonly voteKeysBundleUrl: string | null
  readonly voteKeysBundleHash: string | null
}

export interface ElectionConfigSource {
  getElectionConfig(portalElectionId: string): Promise<ElectionConfig | null>
}

export interface RelayerRegistry {
  readonly version: 3
  readonly chains: readonly ChainConfig[]
}

/**
 * Snapshot returned by the resolver to use-cases. Carries everything
 * needed to enqueue a vote intent without forcing the caller to
 * traverse the registry or the runtime manager.
 */
export interface ResolvedElectionConfig {
  readonly portalElectionId: string
  readonly state: string
  readonly chainRef: ChainRef
  readonly chainId: number
  readonly tier: ChainTier
  readonly electionAddress: string
  readonly voteKeysBundle: Uint8Array | null
}

export interface RelayerLogger {
  info(message: string, extra?: Record<string, unknown>): void
  warn(message: string, extra?: Record<string, unknown>): void
  error(message: string, extra?: Record<string, unknown>): void
}

export type ChainHealthStatus = 'up' | 'degraded' | 'down' | 'disabled'

export interface ChainWorkloadSummary {
  readonly chainRef: ChainRef
  readonly queued: number
  readonly broadcasting: number
  readonly pendingConfirmation: number
  readonly confirmed: number
  readonly reverted: number
  readonly active: number
}

export interface ChainHealthSnapshot {
  readonly chainRef: ChainRef
  readonly tier: ChainTier
  readonly chainId: number
  readonly status: ChainHealthStatus
  readonly lastObservedBlock: number | null
  readonly lastError: string | null
  readonly nextRetryAt: string | null
  readonly signerAddress: string
}

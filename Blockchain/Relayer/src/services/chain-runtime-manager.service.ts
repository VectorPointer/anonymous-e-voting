import type {
  ChainConfig,
  ChainHealthSnapshot,
  ChainHealthStatus,
  ChainRef,
  ChainTier,
  RelayerLogger,
} from '../domain/types.js'
import { ConfigurationMissingError } from '../domain/errors.js'
import { ChainClient, getSignerAddressForPrivateKey } from './chain-client.service.js'
import type { RelayerRegistryService } from './relayer-registry.service.js'
import type { SecretResolver } from './secret-resolver.service.js'
import { getErrorMessage } from '../utils/error-message.js'

const DEFAULT_INITIAL_BACKOFF_MS = 1_000
const DEFAULT_MAX_BACKOFF_MS = 60_000
const DEFAULT_FAILURE_THRESHOLD = 3

export type ChainRuntimeManagerLogger = RelayerLogger

export interface ChainRuntimeManagerConfig {
  readonly initialBackoffMs?: number
  readonly maxBackoffMs?: number
  readonly failureThreshold?: number
  readonly workloadInspector?: ChainRuntimeWorkloadInspector
  readonly lifecycleStore?: ChainRuntimeLifecycleStore
}

export interface ChainRuntimeWorkloadInspector {
  hasActiveWork(chainRef: ChainRef): Promise<boolean>
}

export interface ChainRuntimeLifecycleStore {
  listPausedChainRefs(): Promise<readonly ChainRef[]>
  setChainPaused(chainRef: ChainRef, paused: boolean, reason: string | null): Promise<void>
}

export interface ReloadDelta {
  readonly added: readonly ChainRef[]
  readonly updated: readonly ChainRef[]
  readonly removed: readonly ChainRef[]
  readonly disabled: readonly ChainRef[]
  readonly enabled: readonly ChainRef[]
}

export interface ChainRuntimeLease {
  readonly client: ChainClient
  release(): void
}

interface ManagedChainClient {
  readonly client: ChainClient
  inFlight: number
  retired: boolean
}

interface ChainRuntime {
  readonly chainRef: ChainRef
  tier: ChainTier
  chainId: number
  activeClient: ManagedChainClient
  config: ChainConfig
  status: ChainHealthStatus
  consecutiveFailures: number
  backoffMs: number
  nextRetryAt: number | null
  lastObservedBlock: number | null
  lastError: string | null
}

/**
 * Owns the per-chain runtimes and is the only component that builds or
 * replaces a `ChainClient`. Workers/use-cases consume the read-only
 * snapshot and `getRuntime()`; they never see env, registry, or secret
 * material directly. Hot reload is implemented as a structural diff of
 * the registry, never as a mutation of an already-running client.
 */
export class ChainRuntimeManager {
  private readonly initialBackoffMs: number
  private readonly maxBackoffMs: number
  private readonly failureThreshold: number
  private readonly workloadInspector: ChainRuntimeWorkloadInspector | null
  private readonly lifecycleStore: ChainRuntimeLifecycleStore | null
  private readonly runtimes = new Map<ChainRef, ChainRuntime>()

  constructor(
    private readonly registry: RelayerRegistryService,
    private readonly secretResolver: SecretResolver,
    private readonly logger: ChainRuntimeManagerLogger,
    config: ChainRuntimeManagerConfig = {},
  ) {
    this.initialBackoffMs = config.initialBackoffMs ?? DEFAULT_INITIAL_BACKOFF_MS
    this.maxBackoffMs = config.maxBackoffMs ?? DEFAULT_MAX_BACKOFF_MS
    this.failureThreshold = config.failureThreshold ?? DEFAULT_FAILURE_THRESHOLD
    this.workloadInspector = config.workloadInspector ?? null
    this.lifecycleStore = config.lifecycleStore ?? null
  }

  /**
   * Builds the initial set of runtimes from the registry on disk. Called
   * exactly once during bootstrap; subsequent reconfiguration MUST go
   * through `reloadRegistry`.
   */
  async initialize(): Promise<void> {
    if (this.runtimes.size > 0) {
      throw new Error('ChainRuntimeManager already initialised')
    }
    const chains = await this.registry.listChains()
    const paused = await this.readPausedChainRefs()
    for (const chain of chains) {
      const client = await this.buildClient(chain)
      const runtime = this.makeRuntime(chain, client)
      if (paused.has(chain.chainRef)) {
        this.disableRuntime(runtime, 'paused by persisted relayer lifecycle state')
      }
      this.runtimes.set(chain.chainRef, runtime)
      this.logger.info('chain=registered', {
        chainRef: chain.chainRef,
        chainId: chain.chainId,
        tier: chain.tier,
        signer: client.getSignerAddress(),
      })
    }
  }

  /**
   * Reconciles the in-memory runtimes against the registry on disk:
   * adds new chains, updates chains whose RPC/chainId/keyRef changed,
   * and disposes of chains that no longer appear. Existing runtimes
   * whose config is identical keep their open RPC sockets and health
   * state; only modified ones are torn down and rebuilt.
   */
  async reloadRegistry(): Promise<ReloadDelta> {
    const chains = await this.registry.listChains()
    const next = new Map<ChainRef, ChainConfig>(chains.map((c) => [c.chainRef, c]))
    const paused = await this.readPausedChainRefs()

    const added: ChainRef[] = []
    const updated: ChainRef[] = []
    const removed: ChainRef[] = []
    const disabled: ChainRef[] = []
    const enabled: ChainRef[] = []

    for (const [chainRef, runtime] of Array.from(this.runtimes)) {
      if (!next.has(chainRef)) {
        if (await this.hasActiveWork(chainRef)) {
          if (runtime.status !== 'disabled') {
            this.disableRuntime(runtime, 'removed from registry while active vote work still exists')
            disabled.push(chainRef)
            this.logger.warn('chain=disabled', { chainRef, reason: runtime.lastError })
          }
        } else {
          this.retireClient(runtime.activeClient)
          this.runtimes.delete(chainRef)
          removed.push(chainRef)
          this.logger.warn('chain=removed', { chainRef })
        }
      }
    }

    for (const chain of chains) {
      const existing = this.runtimes.get(chain.chainRef)
      if (!existing) {
        const client = await this.buildClient(chain)
        const runtime = this.makeRuntime(chain, client)
        if (paused.has(chain.chainRef)) {
          this.disableRuntime(runtime, 'paused by persisted relayer lifecycle state')
        }
        this.runtimes.set(chain.chainRef, runtime)
        added.push(chain.chainRef)
        this.logger.info('chain=added', {
          chainRef: chain.chainRef,
          chainId: chain.chainId,
          tier: chain.tier,
          signer: client.getSignerAddress(),
        })
        continue
      }
      if (chainConfigsEqual(existing.config, chain)) {
        const nextSignerAddress = await this.resolveSignerAddress(chain)
        if (sameAddress(existing.activeClient.client.getSignerAddress(), nextSignerAddress)) {
          if (paused.has(chain.chainRef)) {
            if (existing.status !== 'disabled') {
              this.disableRuntime(existing, 'paused by persisted relayer lifecycle state')
              disabled.push(chain.chainRef)
              this.logger.warn('chain=disabled', { chainRef: chain.chainRef, reason: existing.lastError })
            }
          } else if (existing.status === 'disabled') {
            this.resetOperationalState(existing)
            enabled.push(chain.chainRef)
            this.logger.info('chain=enabled', {
              chainRef: chain.chainRef,
              chainId: chain.chainId,
              tier: chain.tier,
              signer: existing.activeClient.client.getSignerAddress(),
            })
          }
          continue
        }
      }
      if (chainConfigsEqual(existing.config, chain)) {
        this.logger.info('chain=key-rotated', { chainRef: chain.chainRef })
      }

      this.retireClient(existing.activeClient)
      const client = await this.buildClient(chain)
      existing.activeClient = this.manageClient(client)
      existing.config = chain
      existing.tier = chain.tier
      existing.chainId = chain.chainId
      if (paused.has(chain.chainRef)) {
        this.disableRuntime(existing, 'paused by persisted relayer lifecycle state')
      } else {
        this.resetOperationalState(existing)
      }
      updated.push(chain.chainRef)
      this.logger.info('chain=updated', {
        chainRef: chain.chainRef,
        chainId: chain.chainId,
        tier: chain.tier,
        signer: client.getSignerAddress(),
      })
    }

    return { added, updated, removed, disabled, enabled }
  }

  destroy(): void {
    for (const runtime of this.runtimes.values()) {
      this.retireClient(runtime.activeClient)
    }
    this.runtimes.clear()
  }

  /**
   * Read-only snapshot of every chain currently managed. Workers consume
   * this to iterate per-chain without holding a reference to the
   * mutable runtime — the manager is the only writer.
   */
  listChainRefs(): readonly ChainRef[] {
    return Array.from(this.runtimes.keys())
  }

  hasChain(chainRef: ChainRef): boolean {
    return this.runtimes.has(chainRef)
  }

  /**
   * Returns a lease on the live `ChainClient` for a chain, but only when
   * the chain is currently allowed to operate (i.e. not in a backoff
   * window). Returns `null` if the chain does not exist or is parked.
   */
  acquireLease(chainRef: ChainRef): ChainRuntimeLease | null {
    const runtime = this.runtimes.get(chainRef)
    if (!runtime) return null
    if (runtime.status === 'disabled') return null
    if (runtime.nextRetryAt !== null && runtime.nextRetryAt > Date.now()) return null
    return this.makeLease(runtime.activeClient)
  }

  /**
   * Resolves a lease regardless of backoff state — used by readiness
   * endpoints that intentionally probe DOWN chains.
   */
  inspectLease(chainRef: ChainRef): ChainRuntimeLease | null {
    const runtime = this.runtimes.get(chainRef)
    return runtime ? this.makeLease(runtime.activeClient) : null
  }

  recordOperationalFailure(chainRef: ChainRef, error: string): void {
    const runtime = this.runtimes.get(chainRef)
    if (!runtime || runtime.status === 'disabled') return
    runtime.consecutiveFailures += 1
    runtime.lastError = error
    runtime.backoffMs = Math.min(this.maxBackoffMs, Math.max(this.initialBackoffMs, runtime.backoffMs * 2))
    runtime.nextRetryAt = Date.now() + runtime.backoffMs
    if (runtime.consecutiveFailures >= this.failureThreshold) {
      if (runtime.status !== 'down') {
        runtime.status = 'down'
        this.logger.error('chain=down', { chainRef, error, backoffMs: runtime.backoffMs })
      }
    } else if (runtime.status === 'up') {
      runtime.status = 'degraded'
      this.logger.warn('chain=degraded', { chainRef, error, backoffMs: runtime.backoffMs })
    }
  }

  recordOperationalSuccess(chainRef: ChainRef, blockNumber?: number): void {
    const runtime = this.runtimes.get(chainRef)
    if (!runtime || runtime.status === 'disabled') return
    if (runtime.status !== 'up') {
      this.logger.info('chain=up', { chainRef, signer: runtime.activeClient.client.getSignerAddress() })
    }
    runtime.consecutiveFailures = 0
    runtime.backoffMs = this.initialBackoffMs
    runtime.nextRetryAt = null
    runtime.lastError = null
    runtime.status = 'up'
    if (typeof blockNumber === 'number') runtime.lastObservedBlock = blockNumber
  }

  async disableChain(chainRef: ChainRef, reason: string): Promise<boolean> {
    const runtime = this.runtimes.get(chainRef)
    if (!runtime) return false
    if (this.lifecycleStore) await this.lifecycleStore.setChainPaused(chainRef, true, reason)
    this.disableRuntime(runtime, reason)
    this.logger.warn('chain=disabled', { chainRef, reason })
    return true
  }

  async enableChain(chainRef: ChainRef): Promise<boolean> {
    const runtime = this.runtimes.get(chainRef)
    if (!runtime) return false
    if (this.lifecycleStore) await this.lifecycleStore.setChainPaused(chainRef, false, null)
    this.resetOperationalState(runtime)
    this.logger.info('chain=enabled', { chainRef })
    return true
  }

  snapshot(chainRef: ChainRef): ChainHealthSnapshot | null {
    const runtime = this.runtimes.get(chainRef)
    if (!runtime) return null
    return this.buildSnapshot(runtime)
  }

  snapshotAll(): readonly ChainHealthSnapshot[] {
    return Array.from(this.runtimes.values(), (runtime) => this.buildSnapshot(runtime))
  }

  private buildSnapshot(runtime: ChainRuntime): ChainHealthSnapshot {
    return {
      chainRef: runtime.chainRef,
      chainId: runtime.chainId,
      tier: runtime.tier,
      status: runtime.status,
      lastObservedBlock: runtime.lastObservedBlock,
      lastError: runtime.lastError,
      nextRetryAt: runtime.nextRetryAt === null ? null : new Date(runtime.nextRetryAt).toISOString(),
      signerAddress: runtime.activeClient.client.getSignerAddress(),
    }
  }

  private async buildClient(chain: ChainConfig): Promise<ChainClient> {
    const key = await this.resolveRelayerKey(chain)
    try {
      return new ChainClient({ chain, relayerPrivateKey: key })
    } catch (error) {
      throw new ConfigurationMissingError(
        `Invalid relayer key for chain '${chain.chainRef}': ${getErrorMessage(error)}`,
      )
    }
  }

  private async resolveSignerAddress(chain: ChainConfig): Promise<string> {
    const key = await this.resolveRelayerKey(chain)
    try {
      return getSignerAddressForPrivateKey(key)
    } catch (error) {
      throw new ConfigurationMissingError(
        `Invalid relayer key for chain '${chain.chainRef}': ${getErrorMessage(error)}`,
      )
    }
  }

  private async resolveRelayerKey(chain: ChainConfig): Promise<string> {
    try {
      return await this.secretResolver.resolveSecret(chain.relayerKeyRef)
    } catch (error) {
      throw new ConfigurationMissingError(
        `Could not resolve relayer key for chain '${chain.chainRef}': ${getErrorMessage(error)}`,
      )
    }
  }

  private async hasActiveWork(chainRef: ChainRef): Promise<boolean> {
    if (!this.workloadInspector) return false
    try {
      return await this.workloadInspector.hasActiveWork(chainRef)
    } catch (error) {
      this.logger.warn('chain=active-work-check-failed', { chainRef, error: getErrorMessage(error) })
      return true
    }
  }

  private async readPausedChainRefs(): Promise<ReadonlySet<ChainRef>> {
    if (!this.lifecycleStore) return new Set()
    try {
      return new Set(await this.lifecycleStore.listPausedChainRefs())
    } catch (error) {
      this.logger.warn('chain=lifecycle-state-read-failed', { error: getErrorMessage(error) })
      return new Set()
    }
  }

  private disableRuntime(runtime: ChainRuntime, reason: string): void {
    runtime.status = 'disabled'
    runtime.nextRetryAt = null
    runtime.lastError = reason
  }

  private resetOperationalState(runtime: ChainRuntime): void {
    runtime.status = 'up'
    runtime.consecutiveFailures = 0
    runtime.backoffMs = this.initialBackoffMs
    runtime.nextRetryAt = null
    runtime.lastError = null
  }

  private makeRuntime(chain: ChainConfig, client: ChainClient): ChainRuntime {
    return {
      chainRef: chain.chainRef,
      tier: chain.tier,
      chainId: chain.chainId,
      activeClient: this.manageClient(client),
      config: chain,
      status: 'up',
      consecutiveFailures: 0,
      backoffMs: this.initialBackoffMs,
      nextRetryAt: null,
      lastObservedBlock: null,
      lastError: null,
    }
  }

  private manageClient(client: ChainClient): ManagedChainClient {
    return { client, inFlight: 0, retired: false }
  }

  private makeLease(managed: ManagedChainClient): ChainRuntimeLease {
    managed.inFlight += 1
    let released = false
    return {
      client: managed.client,
      release: () => {
        if (released) return
        released = true
        managed.inFlight = Math.max(0, managed.inFlight - 1)
        if (managed.retired && managed.inFlight === 0) {
          managed.client.destroy()
        }
      },
    }
  }

  private retireClient(managed: ManagedChainClient): void {
    managed.retired = true
    if (managed.inFlight === 0) {
      managed.client.destroy()
    }
  }
}

function chainConfigsEqual(a: ChainConfig, b: ChainConfig): boolean {
  return (
    a.chainRef === b.chainRef
    && a.tier === b.tier
    && a.chainId === b.chainId
    && a.rpcUrl === b.rpcUrl
    && a.relayerKeyRef === b.relayerKeyRef
  )
}

function sameAddress(left: string, right: string): boolean {
  return left.toLowerCase() === right.toLowerCase()
}

import { BlockchainRejectedError, BlockchainUnavailableError } from '../domain/errors.js'
import type { ChainRef, RelayerLogger } from '../domain/types.js'
import { toPublicErrorMessage } from '../utils/error-message.js'
import type { ChainClient } from './chain-client.service.js'
import type { ChainRuntimeManager } from './chain-runtime-manager.service.js'
import type { PrepareNextBroadcastResult, VoteIntentStore } from './vote-intent-store.service.js'

const DEFAULT_POLL_INTERVAL_MS = 1_000
const DEFAULT_MAX_INTENTS_PER_CHAIN_PER_TICK = 10

export type VoteOutboxWorkerLogger = RelayerLogger

export interface VoteOutboxWorkerConfig {
  pollIntervalMs?: number
  maxIntentsPerChainPerTick?: number
}

/**
 * Drains the outbox per-chain. One worker, one timer; on each tick it
 * iterates over every chain currently registered in the runtime manager
 * and tries to broadcast its next queued intent. Chains in backoff or
 * disabled are skipped — operational failure on chain X never blocks
 * chain Y, which is the whole point of the multi-network split.
 */
export class VoteOutboxWorker {
  private readonly pollIntervalMs: number
  private readonly maxIntentsPerChainPerTick: number
  private timer: NodeJS.Timeout | null = null
  private running = false
  private draining = false

  constructor(
    private readonly store: VoteIntentStore,
    private readonly manager: ChainRuntimeManager,
    private readonly logger: VoteOutboxWorkerLogger,
    config: VoteOutboxWorkerConfig = {},
  ) {
    this.pollIntervalMs = config.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS
    this.maxIntentsPerChainPerTick = config.maxIntentsPerChainPerTick ?? DEFAULT_MAX_INTENTS_PER_CHAIN_PER_TICK
  }

  start(): void {
    if (this.running) return
    this.running = true
    this.schedule(0)
  }

  stop(): void {
    this.running = false
    if (this.timer !== null) {
      clearTimeout(this.timer)
      this.timer = null
    }
  }

  private schedule(delayMs: number): void {
    if (!this.running || this.timer !== null) return
    this.timer = setTimeout(() => {
      this.timer = null
      void this.drainAllChains().catch((error) => {
        this.logger.error('Vote outbox worker crashed while draining', { error: toPublicErrorMessage(error) })
      })
    }, delayMs)
    if (typeof this.timer.unref === 'function') this.timer.unref()
  }

  private async drainAllChains(): Promise<void> {
    if (this.draining) return
    this.draining = true
    try {
      for (const chainRef of this.manager.listChainRefs()) {
        if (!this.running) break
        await this.drainChain(chainRef)
      }
    } finally {
      this.draining = false
      this.schedule(this.pollIntervalMs)
    }
  }

  private async drainChain(chainRef: ChainRef): Promise<void> {
    let processedCount = 0
    while (this.running && processedCount < this.maxIntentsPerChainPerTick) {
      const processed = await this.processOne(chainRef)
      if (!processed) break
      processedCount += 1
    }
  }

  private async processOne(chainRef: ChainRef): Promise<boolean> {
    const lease = this.manager.acquireLease(chainRef)
    if (!lease) {
      // Chain in backoff or disabled; come back to it next tick.
      return false
    }

    try {
      const { client } = lease
      let prepared: PrepareNextBroadcastResult

      try {
        await client.verifyChainId()
        prepared = await this.store.prepareNextBroadcast(chainRef, {
          chainRef,
          chainId: client.chainId,
          signerAddress: client.getSignerAddress(),
          getChainPendingNonce: () => client.getChainPendingNonce(),
          preflight: async (intent) => {
            try {
              await client.preflightVote(intent.electionAddress, intent.payload.contractCall)
              return { ok: true }
            } catch (error) {
              if (error instanceof BlockchainRejectedError) {
                return { ok: false, error: error.publicMessage }
              }
              throw error
            }
          },
          sign: (intent, nonce) =>
            client.signVoteWithNonce(intent.electionAddress, intent.payload.contractCall, nonce),
        })
      } catch (error) {
        if (error instanceof BlockchainUnavailableError) {
          this.manager.recordOperationalFailure(chainRef, error.publicMessage)
          this.logger.warn('vote=transport-failure', { chainRef, error: error.publicMessage })
          return false
        }
        this.logger.error('vote=prepare-failed', { chainRef, error: toPublicErrorMessage(error) })
        return false
      }

      if (prepared.kind === 'none') {
        this.manager.recordOperationalSuccess(chainRef)
        return false
      }

      if (prepared.kind === 'reverted') {
        this.logger.warn('vote=preflight-reverted', {
          chainRef,
          intentId: prepared.intentId,
          relayerTxId: prepared.relayerTxId,
          error: prepared.error,
        })
        return true
      }

      try {
        await client.broadcastSignedVote(prepared.rawTransaction, prepared.txHash)
        await this.store.markIntentPendingConfirmation(chainRef, prepared.intentId, prepared.txHash)
        this.manager.recordOperationalSuccess(chainRef)
        this.logger.info('vote=broadcast', {
          chainRef,
          intentId: prepared.intentId,
          relayerTxId: prepared.relayerTxId,
          txHash: prepared.txHash,
          nonce: prepared.nonce,
        })
      } catch (error) {
        if (error instanceof BlockchainUnavailableError) {
          this.manager.recordOperationalFailure(chainRef, error.publicMessage)
          this.logger.warn('vote=broadcast-deferred', {
            chainRef,
            intentId: prepared.intentId,
            relayerTxId: prepared.relayerTxId,
            txHash: prepared.txHash,
            error: error.publicMessage,
          })
          return false
        }

        const message = toPublicErrorMessage(error)
        return this.reconcileBroadcastFailure(chainRef, client, prepared, message)
      }

      return true
    } finally {
      lease.release()
    }
  }

  private async reconcileBroadcastFailure(
    chainRef: ChainRef,
    client: ChainClient,
    prepared: Extract<PrepareNextBroadcastResult, { kind: 'broadcast' }>,
    error: string,
  ): Promise<boolean> {
    try {
      const confirmation = await client.getTransactionConfirmation(prepared.txHash)
      if (confirmation.status === 'confirmed') {
        await this.store.markIntentConfirmed(chainRef, prepared.txHash, confirmation.blockNumber)
        this.manager.recordOperationalSuccess(chainRef, confirmation.blockNumber)
        this.logger.info('vote=confirmed-after-broadcast-error', {
          chainRef,
          intentId: prepared.intentId,
          relayerTxId: prepared.relayerTxId,
          txHash: prepared.txHash,
          blockNumber: confirmation.blockNumber,
          error,
        })
        return true
      }
      if (confirmation.status === 'reverted') {
        await this.store.markIntentRevertedByTxHash(chainRef, prepared.txHash, confirmation.error)
        this.manager.recordOperationalSuccess(chainRef, confirmation.blockNumber ?? undefined)
        this.logger.warn('vote=reverted-after-broadcast-error', {
          chainRef,
          intentId: prepared.intentId,
          relayerTxId: prepared.relayerTxId,
          txHash: prepared.txHash,
          blockNumber: confirmation.blockNumber,
          error: confirmation.error,
          broadcastError: error,
        })
        return true
      }
    } catch (confirmationError) {
      if (confirmationError instanceof BlockchainUnavailableError) {
        this.manager.recordOperationalFailure(chainRef, confirmationError.publicMessage)
        this.logger.warn('vote=broadcast-error-confirmation-deferred', {
          chainRef,
          intentId: prepared.intentId,
          relayerTxId: prepared.relayerTxId,
          txHash: prepared.txHash,
          error: confirmationError.publicMessage,
          broadcastError: error,
        })
        return false
      }
      this.logger.error('vote=broadcast-error-confirmation-failed', {
        chainRef,
        intentId: prepared.intentId,
        relayerTxId: prepared.relayerTxId,
        txHash: prepared.txHash,
        error: toPublicErrorMessage(confirmationError),
        broadcastError: error,
      })
      return false
    }

    this.logger.warn('vote=broadcast-uncertain', {
      chainRef,
      intentId: prepared.intentId,
      relayerTxId: prepared.relayerTxId,
      txHash: prepared.txHash,
      error,
    })
    return false
  }
}

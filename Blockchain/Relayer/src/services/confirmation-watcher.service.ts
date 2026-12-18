import { BlockchainUnavailableError } from '../domain/errors.js'
import type { ChainRef, RelayerLogger } from '../domain/types.js'
import { toPublicErrorMessage } from '../utils/error-message.js'
import type { ChainRuntimeManager } from './chain-runtime-manager.service.js'
import type { VoteIntentStore } from './vote-intent-store.service.js'

const DEFAULT_BLOCK_POLL_INTERVAL_MS = 5_000
const DEFAULT_BATCH_SIZE = 100

export type ConfirmationWatcherLogger = RelayerLogger

export interface ConfirmationWatcherConfig {
  blockPollIntervalMs?: number
  batchSize?: number
}

/**
 * Polls each chain's `latestBlock` and reconciles pending confirmations
 * row-by-row. The advisory lock includes the `chainRef` so the watcher
 * for a busy chain never blocks the watcher for a quiet one running in
 * a different replica/process.
 */
export class ConfirmationWatcher {
  private readonly blockPollIntervalMs: number
  private readonly batchSize: number
  private timer: NodeJS.Timeout | null = null
  private running = false
  private checking = false

  constructor(
    private readonly store: VoteIntentStore,
    private readonly manager: ChainRuntimeManager,
    private readonly logger: ConfirmationWatcherLogger,
    config: ConfirmationWatcherConfig = {},
  ) {
    this.blockPollIntervalMs = config.blockPollIntervalMs ?? DEFAULT_BLOCK_POLL_INTERVAL_MS
    this.batchSize = config.batchSize ?? DEFAULT_BATCH_SIZE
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
      void this.checkAllChains().catch((error) => {
        this.logger.error('confirmation-watcher=crashed', { error: toPublicErrorMessage(error) })
      })
    }, delayMs)
    if (typeof this.timer.unref === 'function') this.timer.unref()
  }

  private async checkAllChains(): Promise<void> {
    if (this.checking) return
    this.checking = true
    try {
      for (const chainRef of this.manager.listChainRefs()) {
        if (!this.running) break
        await this.checkChain(chainRef)
      }
    } finally {
      this.checking = false
      this.schedule(this.blockPollIntervalMs)
    }
  }

  private async checkChain(chainRef: ChainRef): Promise<void> {
    await this.store.runExclusive(`relayer:confirmation:${chainRef}`, () => this.checkChainExclusive(chainRef))
  }

  private async checkChainExclusive(chainRef: ChainRef): Promise<void> {
    const lease = this.manager.acquireLease(chainRef)
    if (!lease) return

    try {
      const { client } = lease
      let blockNumber: number
      try {
        await client.verifyChainId()
        blockNumber = await client.getBlockNumber()
      } catch (error) {
        this.manager.recordOperationalFailure(chainRef, toPublicErrorMessage(error))
        this.logger.warn('confirmation-watcher=block-read-failed', {
          chainRef,
          error: toPublicErrorMessage(error),
        })
        return
      }

      this.manager.recordOperationalSuccess(chainRef, blockNumber)

      const pending = await this.store.listPendingConfirmations(chainRef, this.batchSize)
      for (const vote of pending) {
        try {
          const confirmation = await client.getTransactionConfirmation(vote.txHash)
          if (confirmation.status === 'confirmed') {
            await this.store.markIntentConfirmed(chainRef, vote.txHash, confirmation.blockNumber)
            this.logger.info('vote=confirmed', {
              chainRef,
              intentId: vote.id,
              relayerTxId: vote.relayerTxId,
              txHash: vote.txHash,
              blockNumber: confirmation.blockNumber,
            })
          } else if (confirmation.status === 'reverted') {
            await this.store.markIntentRevertedByTxHash(chainRef, vote.txHash, confirmation.error)
            this.logger.warn('vote=reverted', {
              chainRef,
              intentId: vote.id,
              relayerTxId: vote.relayerTxId,
              txHash: vote.txHash,
              blockNumber: confirmation.blockNumber,
              error: confirmation.error,
            })
          }
        } catch (error) {
          if (error instanceof BlockchainUnavailableError) {
            this.manager.recordOperationalFailure(chainRef, error.publicMessage)
            this.logger.warn('confirmation-watcher=transport-failure', {
              chainRef,
              intentId: vote.id,
              relayerTxId: vote.relayerTxId,
              txHash: vote.txHash,
              error: error.publicMessage,
            })
            return
          }
          this.logger.error('confirmation-watcher=check-failed', {
            chainRef,
            intentId: vote.id,
            relayerTxId: vote.relayerTxId,
            txHash: vote.txHash,
            blockNumber,
            error: toPublicErrorMessage(error),
          })
        }
      }
    } finally {
      lease.release()
    }
  }
}

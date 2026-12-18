import { BlockchainUnavailableError } from '../domain/errors.js'
import type { ChainRef, RelayerLogger } from '../domain/types.js'
import { toPublicErrorMessage } from '../utils/error-message.js'
import type { ChainClient } from './chain-client.service.js'
import type { ChainRuntimeManager } from './chain-runtime-manager.service.js'
import type { RecoverableBroadcastRecord, VoteIntentStore } from './vote-intent-store.service.js'

const DEFAULT_INTERVAL_MS = 30_000
const DEFAULT_STALE_AFTER_MS = 30_000
const DEFAULT_BATCH_SIZE = 100

export type VoteRecoveryLogger = RelayerLogger

export interface VoteRecoveryConfig {
  intervalMs?: number
  staleAfterMs?: number
  batchSize?: number
}

/**
 * Per-chain reconciliation. For each chain it:
 *   1. rebroadcasts signed-but-unconfirmed transactions whose mempool
 *      slot may have been evicted; and
 *   2. fills nonce gaps with a self-payment so subsequent votes can
 *      land — strictly within the `(chainRef, chainId, signerAddress)`
 *      scope, never crossing chains.
 */
export class VoteRecoveryService {
  private readonly intervalMs: number
  private readonly staleAfterMs: number
  private readonly batchSize: number
  private timer: NodeJS.Timeout | null = null
  private running = false
  private reconciling = false

  constructor(
    private readonly store: VoteIntentStore,
    private readonly manager: ChainRuntimeManager,
    private readonly logger: VoteRecoveryLogger,
    config: VoteRecoveryConfig = {},
  ) {
    this.intervalMs = config.intervalMs ?? DEFAULT_INTERVAL_MS
    this.staleAfterMs = config.staleAfterMs ?? DEFAULT_STALE_AFTER_MS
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
      void this.reconcileAll().catch((error) => {
        this.logger.error('recovery=crashed', { error: toPublicErrorMessage(error) })
      })
    }, delayMs)
    if (typeof this.timer.unref === 'function') this.timer.unref()
  }

  private async reconcileAll(): Promise<void> {
    if (this.reconciling) return
    this.reconciling = true
    try {
      for (const chainRef of this.manager.listChainRefs()) {
        if (!this.running) break
        await this.reconcileChain(chainRef)
      }
    } finally {
      this.reconciling = false
      this.schedule(this.intervalMs)
    }
  }

  private async reconcileChain(chainRef: ChainRef): Promise<void> {
    await this.store.runExclusive(`relayer:recovery:${chainRef}`, () => this.reconcileChainExclusive(chainRef))
  }

  private async reconcileChainExclusive(chainRef: ChainRef): Promise<void> {
    const lease = this.manager.acquireLease(chainRef)
    if (!lease) return

    try {
      const { client } = lease
      try {
        await client.verifyChainId()
      } catch (error) {
        if (error instanceof BlockchainUnavailableError) {
          this.manager.recordOperationalFailure(chainRef, error.publicMessage)
          this.logger.warn('recovery=chain-id-check-failed', { chainRef, error: error.publicMessage })
          return
        }
        this.logger.warn('recovery=chain-id-check-failed', { chainRef, error: toPublicErrorMessage(error) })
        return
      }

      const staleBefore = new Date(Date.now() - this.staleAfterMs)
      const broadcasts = await this.store.listRecoverableBroadcasts(chainRef, staleBefore, this.batchSize)
      for (const vote of broadcasts) {
        const shouldContinue = await this.rebroadcast(chainRef, client, vote)
        if (!shouldContinue) return
      }

      await this.reconcileNonceGap(chainRef, client)
    } finally {
      lease.release()
    }
  }

  private async rebroadcast(
    chainRef: ChainRef,
    client: ChainClient,
    vote: RecoverableBroadcastRecord,
  ): Promise<boolean> {
    try {
      await client.broadcastSignedVote(vote.rawTransaction, vote.txHash)
      await this.store.markIntentPendingConfirmation(chainRef, vote.id, vote.txHash)
      this.logger.info('vote=rebroadcast', {
        chainRef,
        intentId: vote.id,
        relayerTxId: vote.relayerTxId,
        txHash: vote.txHash,
        nonce: vote.nonce,
        previousStatus: vote.status,
      })
      return true
    } catch (error) {
      if (error instanceof BlockchainUnavailableError) {
        this.manager.recordOperationalFailure(chainRef, error.publicMessage)
        this.logger.warn('recovery=transport-failure', {
          chainRef,
          intentId: vote.id,
          relayerTxId: vote.relayerTxId,
          txHash: vote.txHash,
          error: error.publicMessage,
        })
        return false
      }
      const message = toPublicErrorMessage(error)
      return this.reconcileBroadcastFailure(chainRef, client, vote, message)
    }
  }

  private async reconcileBroadcastFailure(
    chainRef: ChainRef,
    client: ChainClient,
    vote: RecoverableBroadcastRecord,
    error: string,
  ): Promise<boolean> {
    try {
      const confirmation = await client.getTransactionConfirmation(vote.txHash)
      if (confirmation.status === 'confirmed') {
        await this.store.markIntentConfirmed(chainRef, vote.txHash, confirmation.blockNumber)
        this.manager.recordOperationalSuccess(chainRef, confirmation.blockNumber)
        this.logger.info('vote=confirmed-after-rebroadcast-error', {
          chainRef,
          intentId: vote.id,
          relayerTxId: vote.relayerTxId,
          txHash: vote.txHash,
          blockNumber: confirmation.blockNumber,
          error,
        })
        return true
      }
      if (confirmation.status === 'reverted') {
        await this.store.markIntentRevertedByTxHash(chainRef, vote.txHash, confirmation.error)
        this.manager.recordOperationalSuccess(chainRef, confirmation.blockNumber ?? undefined)
        this.logger.warn('vote=reverted-after-rebroadcast-error', {
          chainRef,
          intentId: vote.id,
          relayerTxId: vote.relayerTxId,
          txHash: vote.txHash,
          blockNumber: confirmation.blockNumber,
          error: confirmation.error,
          broadcastError: error,
        })
        return true
      }
    } catch (confirmationError) {
      if (confirmationError instanceof BlockchainUnavailableError) {
        this.manager.recordOperationalFailure(chainRef, confirmationError.publicMessage)
        this.logger.warn('recovery=rebroadcast-confirmation-deferred', {
          chainRef,
          intentId: vote.id,
          relayerTxId: vote.relayerTxId,
          txHash: vote.txHash,
          error: confirmationError.publicMessage,
          broadcastError: error,
        })
        return false
      }
      this.logger.error('recovery=rebroadcast-confirmation-failed', {
        chainRef,
        intentId: vote.id,
        relayerTxId: vote.relayerTxId,
        txHash: vote.txHash,
        error: toPublicErrorMessage(confirmationError),
        broadcastError: error,
      })
      return false
    }

    this.logger.warn('recovery=rebroadcast-uncertain', {
      chainRef,
      intentId: vote.id,
      relayerTxId: vote.relayerTxId,
      txHash: vote.txHash,
      error,
    })
    return false
  }

  private async reconcileNonceGap(chainRef: ChainRef, client: ChainClient): Promise<void> {
    const scope = {
      chainRef,
      chainId: client.chainId,
      signerAddress: client.getSignerAddress(),
    }
    let chainNonce: number
    let nextNonce: number | null
    try {
      chainNonce = await client.getChainPendingNonce()
      nextNonce = await this.store.getNextNonce(scope)
    } catch (error) {
      this.logger.warn('recovery=nonce-state-unread', { chainRef, error: toPublicErrorMessage(error) })
      return
    }

    if (nextNonce === null || chainNonce >= nextNonce) return

    const recoverable = await this.store.findRecoverableBroadcastByNonce(scope, chainNonce)
    if (recoverable) {
      await this.rebroadcast(chainRef, client, recoverable)
      return
    }

    try {
      const filler = await client.signNonceGapFiller(chainNonce)
      await client.broadcastSignedVote(filler.rawTransaction, filler.txHash)
      this.logger.warn('recovery=nonce-filler', {
        chainRef,
        nonce: chainNonce,
        txHash: filler.txHash,
        nextNonce,
      })
    } catch (error) {
      if (error instanceof BlockchainUnavailableError) {
        this.manager.recordOperationalFailure(chainRef, error.publicMessage)
      }
      this.logger.warn('recovery=nonce-filler-failed', {
        chainRef,
        nonce: chainNonce,
        nextNonce,
        error: toPublicErrorMessage(error),
      })
    }
  }
}

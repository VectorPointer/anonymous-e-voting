import { randomUUID } from 'node:crypto'
import { Pool, type PoolClient } from 'pg'
import type { ChainRef, ChainWorkloadSummary } from '../domain/types.js'
import type {
  RelayerVoteAcceptance,
  RelayerVoteStatusResponse,
} from '../types/votePacket.js'
import type {
  EnqueueVoteIntentInput,
  EnqueueVoteIntentResult,
  PendingConfirmationRecord,
  PrepareNextBroadcastInput,
  PrepareNextBroadcastResult,
  RecoverableBroadcastRecord,
  SignerNonceScope,
  VoteIntentReceiptRecord,
  VoteIntentStore,
} from './vote-intent-store.service.js'
import { initializeRelayerSchema } from './postgres/schema.js'
import {
  isUniqueViolation,
  mapLockedVoteIntent,
  mapReceiptRow,
  toPublicStatus,
  type LockedVoteIntentRow,
  type PendingConfirmationRow,
  type RecoverableBroadcastRow,
  type StatusLookupRow,
  type VoteIntentReceiptRow,
} from './postgres/row-types.js'

interface PostgresVoteIntentStoreConfig {
  databaseUrl: string
}

export class PostgresVoteIntentStore implements VoteIntentStore {
  private readonly pool: Pool

  constructor(config: PostgresVoteIntentStoreConfig) {
    this.pool = new Pool({ connectionString: config.databaseUrl })
  }

  async initialize(): Promise<void> {
    await initializeRelayerSchema(this.pool)
  }

  async isReady(): Promise<boolean> {
    try {
      await this.pool.query('SELECT 1')
      return true
    } catch {
      return false
    }
  }

  async runExclusive(lockName: string, task: () => Promise<void>): Promise<boolean> {
    const client = await this.pool.connect()
    try {
      const lock = await client.query<{ acquired: boolean }>(
        `SELECT pg_try_advisory_lock(hashtext($1)::bigint) AS acquired`,
        [lockName],
      )
      if (!lock.rows[0]?.acquired) return false
      try {
        await task()
        return true
      } finally {
        await client.query(`SELECT pg_advisory_unlock(hashtext($1)::bigint)`, [lockName])
      }
    } finally {
      client.release()
    }
  }

  async hasActiveWork(chainRef: ChainRef): Promise<boolean> {
    const result = await this.pool.query<{ exists: number }>(
      `
        SELECT 1 AS exists
        FROM vote_intents
        WHERE chain_ref = $1
          AND status IN ('queued', 'broadcasting', 'pending_confirmation')
        LIMIT 1
      `,
      [chainRef],
    )
    return result.rowCount !== null && result.rowCount > 0
  }

  async getWorkloadSummary(chainRef: ChainRef): Promise<ChainWorkloadSummary> {
    const result = await this.pool.query<{ status: string; count: string }>(
      `
        SELECT status, COUNT(*)::text AS count
        FROM vote_intents
        WHERE chain_ref = $1
        GROUP BY status
      `,
      [chainRef],
    )
    const counts = new Map(result.rows.map((row) => [row.status, Number(row.count)]))
    const queued = counts.get('queued') ?? 0
    const broadcasting = counts.get('broadcasting') ?? 0
    const pendingConfirmation = counts.get('pending_confirmation') ?? 0
    return {
      chainRef,
      queued,
      broadcasting,
      pendingConfirmation,
      confirmed: counts.get('confirmed') ?? 0,
      reverted: counts.get('reverted') ?? 0,
      active: queued + broadcasting + pendingConfirmation,
    }
  }

  async listPausedChainRefs(): Promise<readonly ChainRef[]> {
    const result = await this.pool.query<{ chain_ref: string }>(
      `
        SELECT chain_ref
        FROM relayer_chain_lifecycle
        WHERE paused = TRUE
        ORDER BY chain_ref ASC
      `,
    )
    return result.rows.map((row) => row.chain_ref)
  }

  async setChainPaused(chainRef: ChainRef, paused: boolean, reason: string | null): Promise<void> {
    await this.pool.query(
      `
        INSERT INTO relayer_chain_lifecycle (chain_ref, paused, reason, updated_at)
        VALUES ($1, $2, $3, NOW())
        ON CONFLICT (chain_ref) DO UPDATE
        SET paused = EXCLUDED.paused,
            reason = EXCLUDED.reason,
            updated_at = NOW()
      `,
      [chainRef, paused, reason],
    )
  }

  async enqueueVoteIntent(input: EnqueueVoteIntentInput): Promise<EnqueueVoteIntentResult> {
    const id = randomUUID()
    const relayerTxId = randomUUID()
    try {
      const result = await this.pool.query<VoteIntentReceiptRow>(
        `
          INSERT INTO vote_intents
            (id, relayer_tx_id, portal_election_id, chain_ref, chain_id, election_address,
             nullifier, payload, status, accepted_at)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, 'queued', $9)
          RETURNING id, relayer_tx_id, portal_election_id, nullifier, accepted_at, tx_hash
        `,
        [
          id,
          relayerTxId,
          input.portalElectionId,
          input.chainRef,
          input.chainId,
          input.electionAddress,
          input.nullifier,
          JSON.stringify(input.payload),
          input.acceptedAt,
        ],
      )
      return { kind: 'queued', receipt: mapReceiptRow(result.rows[0]) }
    } catch (error) {
      if (!isUniqueViolation(error)) throw error
      const existing = await this.findReceiptByNullifier(input.portalElectionId, input.nullifier)
      if (!existing) throw error
      return { kind: 'existing', receipt: existing }
    }
  }

  async findVoteIntentReceipt(portalElectionId: string, nullifier: string): Promise<VoteIntentReceiptRecord | null> {
    return this.findReceiptByNullifier(portalElectionId, nullifier)
  }

  async prepareNextBroadcast(
    chainRef: ChainRef,
    input: PrepareNextBroadcastInput,
  ): Promise<PrepareNextBroadcastResult> {
    const client = await this.pool.connect()
    try {
      await client.query('BEGIN')
      const intent = await this.lockNextQueuedIntent(client, chainRef)
      if (!intent) {
        await client.query('COMMIT')
        return { kind: 'none' }
      }

      const preflight = await input.preflight(intent)
      if (!preflight.ok) {
        await this.markIntentRevertedByIdInTransaction(client, chainRef, intent.id, preflight.error)
        await client.query('COMMIT')
        return { kind: 'reverted', intentId: intent.id, relayerTxId: intent.relayerTxId, error: preflight.error }
      }

      const nonce = await this.reserveNonce(client, input)
      const signed = await input.sign(intent, nonce)
      await client.query(
        `
          UPDATE vote_intents
          SET status = 'broadcasting',
              tx_hash = $2,
              raw_transaction = $3,
              nonce = $4,
              signer_address = $5,
              error = NULL,
              updated_at = NOW()
          WHERE id = $1
            AND chain_ref = $6
            AND status = 'queued'
        `,
        [
          intent.id,
          signed.txHash,
          signed.rawTransaction,
          signed.nonce,
          input.signerAddress.toLowerCase(),
          chainRef,
        ],
      )

      await client.query('COMMIT')
      return { kind: 'broadcast', intentId: intent.id, relayerTxId: intent.relayerTxId, ...signed }
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  }

  async getNextNonce(scope: SignerNonceScope): Promise<number | null> {
    const result = await this.pool.query<{ next_nonce: string }>(
      `
        SELECT next_nonce
        FROM relayer_nonce_state
        WHERE chain_ref = $1
          AND chain_id = $2
          AND signer_address = $3
        LIMIT 1
      `,
      [scope.chainRef, scope.chainId, scope.signerAddress.toLowerCase()],
    )
    const value = result.rows[0]?.next_nonce ?? null
    return value === null ? null : Number(value)
  }

  async findRecoverableBroadcastByNonce(
    scope: SignerNonceScope,
    nonce: number,
  ): Promise<RecoverableBroadcastRecord | null> {
    const result = await this.pool.query<RecoverableBroadcastRow>(
      `
        SELECT id, relayer_tx_id, tx_hash, raw_transaction, nonce, status
        FROM vote_intents
        WHERE status IN ('broadcasting', 'pending_confirmation')
          AND tx_hash IS NOT NULL
          AND raw_transaction IS NOT NULL
          AND nonce = $1
          AND chain_ref = $2
          AND chain_id = $3
          AND signer_address = $4
        ORDER BY updated_at ASC
        LIMIT 1
      `,
      [nonce, scope.chainRef, scope.chainId, scope.signerAddress.toLowerCase()],
    )
    const row = result.rows[0]
    return row
      ? {
          id: row.id,
          relayerTxId: row.relayer_tx_id,
          txHash: row.tx_hash,
          rawTransaction: row.raw_transaction,
          nonce: Number(row.nonce),
          status: row.status,
        }
      : null
  }

  async markIntentPendingConfirmation(chainRef: ChainRef, intentId: string, txHash: string): Promise<void> {
    await this.pool.query(
      `
        UPDATE vote_intents
        SET status = 'pending_confirmation',
            updated_at = NOW()
        WHERE chain_ref = $1
          AND id = $2
          AND tx_hash = $3
          AND status IN ('broadcasting', 'pending_confirmation')
      `,
      [chainRef, intentId, txHash],
    )
  }

  async markIntentConfirmed(chainRef: ChainRef, txHash: string, blockNumber: number): Promise<void> {
    await this.pool.query(
      `
        UPDATE vote_intents
        SET status = 'confirmed',
            block_number = $3,
            error = NULL,
            updated_at = NOW()
        WHERE chain_ref = $1
          AND tx_hash = $2
          AND status = 'pending_confirmation'
      `,
      [chainRef, txHash, blockNumber],
    )
  }

  async markIntentRevertedByTxHash(chainRef: ChainRef, txHash: string, error: string): Promise<void> {
    await this.pool.query(
      `
        UPDATE vote_intents
        SET status = 'reverted',
            error = $3,
            updated_at = NOW()
        WHERE chain_ref = $1
          AND tx_hash = $2
          AND status IN ('broadcasting', 'pending_confirmation')
      `,
      [chainRef, txHash, error],
    )
  }

  async listRecoverableBroadcasts(
    chainRef: ChainRef,
    staleBefore: Date,
    limit: number,
  ): Promise<RecoverableBroadcastRecord[]> {
    const result = await this.pool.query<RecoverableBroadcastRow>(
      `
        SELECT id, relayer_tx_id, tx_hash, raw_transaction, nonce, status
        FROM vote_intents
        WHERE chain_ref = $1
          AND status IN ('broadcasting', 'pending_confirmation')
          AND tx_hash IS NOT NULL
          AND raw_transaction IS NOT NULL
          AND nonce IS NOT NULL
          AND updated_at <= $2
        ORDER BY updated_at ASC
        LIMIT $3
      `,
      [chainRef, staleBefore, limit],
    )
    return result.rows.map((row) => ({
      id: row.id,
      relayerTxId: row.relayer_tx_id,
      txHash: row.tx_hash,
      rawTransaction: row.raw_transaction,
      nonce: Number(row.nonce),
      status: row.status,
    }))
  }

  async listPendingConfirmations(chainRef: ChainRef, limit: number): Promise<PendingConfirmationRecord[]> {
    const result = await this.pool.query<PendingConfirmationRow>(
      `
        SELECT id, relayer_tx_id, tx_hash
        FROM vote_intents
        WHERE chain_ref = $1
          AND status = 'pending_confirmation'
          AND tx_hash IS NOT NULL
        ORDER BY updated_at ASC
        LIMIT $2
      `,
      [chainRef, limit],
    )
    return result.rows.map((row) => ({ id: row.id, relayerTxId: row.relayer_tx_id, txHash: row.tx_hash }))
  }

  async readVoteStatus(receipt: RelayerVoteAcceptance): Promise<RelayerVoteStatusResponse | null> {
    const result = await this.pool.query<StatusLookupRow>(
      `
        SELECT id, tx_hash, accepted_at, portal_election_id, nullifier, status, block_number, error
        FROM vote_intents
        WHERE id = $1
          AND accepted_at = $2
          AND portal_election_id = $3
          AND nullifier = $4
        LIMIT 1
      `,
      [receipt.receiptId, receipt.acceptedAt, receipt.portalElectionId, receipt.nullifier],
    )
    const row = result.rows[0]
    if (!row) return null
    return {
      receiptId: row.id,
      txHash: row.tx_hash,
      acceptedAt: row.accepted_at.toISOString(),
      portalElectionId: row.portal_election_id,
      nullifier: row.nullifier,
      status: toPublicStatus(row.status),
      blockNumber: row.block_number === null ? null : Number(row.block_number),
      error: row.error,
    }
  }

  private async findReceiptByNullifier(
    portalElectionId: string,
    nullifier: string,
  ): Promise<VoteIntentReceiptRecord | null> {
    const result = await this.pool.query<VoteIntentReceiptRow>(
      `
        SELECT id, relayer_tx_id, portal_election_id, nullifier, accepted_at, tx_hash
        FROM vote_intents
        WHERE portal_election_id = $1
          AND nullifier = $2
        LIMIT 1
      `,
      [portalElectionId, nullifier],
    )
    const row = result.rows[0]
    return row ? mapReceiptRow(row) : null
  }

  private async lockNextQueuedIntent(client: PoolClient, chainRef: ChainRef) {
    const result = await client.query<LockedVoteIntentRow>(
      `
        SELECT id, relayer_tx_id, portal_election_id, chain_ref, chain_id,
               election_address, nullifier, payload
        FROM vote_intents
        WHERE chain_ref = $1
          AND status = 'queued'
        ORDER BY created_at ASC
        LIMIT 1
        FOR UPDATE SKIP LOCKED
      `,
      [chainRef],
    )
    const row = result.rows[0]
    return row ? mapLockedVoteIntent(row) : null
  }

  private async reserveNonce(client: PoolClient, input: PrepareNextBroadcastInput): Promise<number> {
    const signerAddress = input.signerAddress.toLowerCase()
    const { chainRef, chainId } = input
    const existing = await client.query<{ next_nonce: string }>(
      `
        SELECT next_nonce
        FROM relayer_nonce_state
        WHERE chain_ref = $1
          AND chain_id = $2
          AND signer_address = $3
        FOR UPDATE
      `,
      [chainRef, chainId, signerAddress],
    )

    if (existing.rowCount === 0) {
      const chainNonce = await input.getChainPendingNonce()
      const highestTrackedNonce = await this.getHighestTrackedNonceInTransaction(
        client,
        chainRef,
        chainId,
        signerAddress,
      )
      const initialNextNonce =
        highestTrackedNonce === null ? chainNonce : Math.max(chainNonce, highestTrackedNonce + 1)

      const inserted = await client.query<{ next_nonce: string }>(
        `
          INSERT INTO relayer_nonce_state (chain_ref, chain_id, signer_address, next_nonce)
          VALUES ($1, $2, $3, $4)
          ON CONFLICT (chain_ref, chain_id, signer_address) DO NOTHING
          RETURNING next_nonce
        `,
        [chainRef, chainId, signerAddress, initialNextNonce],
      )

      if (inserted.rowCount === 0) {
        await client.query(
          `
            SELECT next_nonce
            FROM relayer_nonce_state
            WHERE chain_ref = $1
              AND chain_id = $2
              AND signer_address = $3
            FOR UPDATE
          `,
          [chainRef, chainId, signerAddress],
        )
      }
    }

    const reserved = await client.query<{ nonce: string }>(
      `
        UPDATE relayer_nonce_state
        SET next_nonce = next_nonce + 1,
            updated_at = NOW()
        WHERE chain_ref = $1
          AND chain_id = $2
          AND signer_address = $3
        RETURNING next_nonce - 1 AS nonce
      `,
      [chainRef, chainId, signerAddress],
    )
    return Number(reserved.rows[0].nonce)
  }

  private async getHighestTrackedNonceInTransaction(
    client: PoolClient,
    chainRef: ChainRef,
    chainId: number,
    signerAddress: string,
  ): Promise<number | null> {
    const result = await client.query<{ nonce: string | null }>(
      `
        SELECT MAX(nonce) AS nonce
        FROM vote_intents
        WHERE nonce IS NOT NULL
          AND chain_ref = $1
          AND chain_id = $2
          AND signer_address = $3
      `,
      [chainRef, chainId, signerAddress],
    )
    const value = result.rows[0]?.nonce ?? null
    return value === null ? null : Number(value)
  }

  private async markIntentRevertedByIdInTransaction(
    client: PoolClient,
    chainRef: ChainRef,
    intentId: string,
    error: string,
  ): Promise<void> {
    await client.query(
      `
        UPDATE vote_intents
        SET status = 'reverted',
            error = $3,
            updated_at = NOW()
        WHERE chain_ref = $1
          AND id = $2
          AND status = 'queued'
      `,
      [chainRef, intentId, error],
    )
  }
}

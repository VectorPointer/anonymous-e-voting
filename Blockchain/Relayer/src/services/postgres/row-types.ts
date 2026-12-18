import type {
  LockedVoteIntent,
  PreparedVoteIntentPayload,
  VoteIntentReceiptRecord,
  VoteIntentStatus,
} from '../vote-intent-store.service.js'
import type { RelayerVoteStatus, VoteContractCallExport } from '../../types/votePacket.js'

// ── PostgreSQL row shapes ─────────────────────────────────────────────────────

export interface VoteIntentReceiptRow {
  id: string
  relayer_tx_id: string
  portal_election_id: string
  nullifier: string
  accepted_at: Date
  tx_hash: string | null
}

export interface LockedVoteIntentRow {
  id: string
  relayer_tx_id: string
  portal_election_id: string
  chain_ref: string
  chain_id: string
  election_address: string
  nullifier: string
  payload: unknown
}

export interface RecoverableBroadcastRow {
  id: string
  relayer_tx_id: string
  tx_hash: string
  raw_transaction: string
  nonce: string
  status: 'broadcasting' | 'pending_confirmation'
}

export interface PendingConfirmationRow {
  id: string
  relayer_tx_id: string
  tx_hash: string
}

export interface StatusLookupRow {
  id: string
  tx_hash: string | null
  accepted_at: Date
  portal_election_id: string
  nullifier: string
  status: VoteIntentStatus
  block_number: string | null
  error: string | null
}

// ── Utility helpers ───────────────────────────────────────────────────────────

export function isUniqueViolation(error: unknown): boolean {
  return !!error && typeof error === 'object' && 'code' in error && error.code === '23505'
}

export function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString()
}

export function toPublicStatus(status: VoteIntentStatus): RelayerVoteStatus {
  return status === 'confirmed' || status === 'reverted' ? status : 'pending'
}

// ── Row mappers ───────────────────────────────────────────────────────────────

export function mapReceiptRow(row: VoteIntentReceiptRow): VoteIntentReceiptRecord {
  return {
    id: row.id,
    relayerTxId: row.relayer_tx_id,
    portalElectionId: row.portal_election_id,
    nullifier: row.nullifier,
    acceptedAt: toIso(row.accepted_at),
    txHash: row.tx_hash,
  }
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
}

function isContractCall(value: unknown): value is VoteContractCallExport {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  const proof = record.proof
  if (!isStringArray(record.publicInputs) || !proof || typeof proof !== 'object' || Array.isArray(proof)) return false
  const proofRecord = proof as Record<string, unknown>
  return (
    isStringArray(proofRecord.A)
    && proofRecord.A.length === 2
    && Array.isArray(proofRecord.B)
    && proofRecord.B.length === 2
    && proofRecord.B.every((row) => isStringArray(row) && row.length === 2)
    && isStringArray(proofRecord.C)
    && proofRecord.C.length === 2
  )
}

export function mapIntentPayload(value: unknown): PreparedVoteIntentPayload {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('stored vote intent payload is not an object')
  }
  const record = value as Record<string, unknown>
  if (typeof record.electionAddress !== 'string' || !isContractCall(record.contractCall)) {
    throw new Error('stored vote intent payload has an unsupported shape')
  }
  return { electionAddress: record.electionAddress, contractCall: record.contractCall }
}

export function mapLockedVoteIntent(row: LockedVoteIntentRow): LockedVoteIntent {
  return {
    id: row.id,
    relayerTxId: row.relayer_tx_id,
    portalElectionId: row.portal_election_id,
    chainRef: row.chain_ref,
    chainId: Number(row.chain_id),
    electionAddress: row.election_address,
    nullifier: row.nullifier,
    payload: mapIntentPayload(row.payload),
  }
}

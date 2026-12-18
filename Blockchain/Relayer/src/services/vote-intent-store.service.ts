import type { ChainRef } from '../domain/types.js'
import type { ChainWorkloadSummary } from '../domain/types.js'
import type {
  RelayerVoteAcceptance,
  RelayerVoteStatusResponse,
  VoteContractCallExport,
} from '../types/votePacket.js'

export type VoteIntentStatus =
  | 'queued'
  | 'broadcasting'
  | 'pending_confirmation'
  | 'confirmed'
  | 'reverted'

export interface PreparedVoteIntentPayload {
  electionAddress: string
  contractCall: VoteContractCallExport
}

export interface VoteIntentReceiptRecord {
  id: string
  portalElectionId: string
  nullifier: string
  acceptedAt: string
  txHash: string | null
  relayerTxId: string
}

export interface EnqueueVoteIntentInput {
  portalElectionId: string
  chainRef: ChainRef
  chainId: number
  electionAddress: string
  nullifier: string
  payload: PreparedVoteIntentPayload
  acceptedAt: string
}

export type EnqueueVoteIntentResult =
  | { kind: 'queued'; receipt: VoteIntentReceiptRecord }
  | { kind: 'existing'; receipt: VoteIntentReceiptRecord }

export interface LockedVoteIntent {
  id: string
  relayerTxId: string
  portalElectionId: string
  chainRef: ChainRef
  chainId: number
  electionAddress: string
  nullifier: string
  payload: PreparedVoteIntentPayload
}

export interface SignerNonceScope {
  chainRef: ChainRef
  chainId: number
  signerAddress: string
}

export interface SignedIntentTransaction {
  txHash: string
  rawTransaction: string
  nonce: number
}

export type PreflightResult = { ok: true } | { ok: false; error: string }

export interface PrepareNextBroadcastInput extends SignerNonceScope {
  getChainPendingNonce(): Promise<number>
  preflight(intent: LockedVoteIntent): Promise<PreflightResult>
  sign(intent: LockedVoteIntent, nonce: number): Promise<SignedIntentTransaction>
}

export type PrepareNextBroadcastResult =
  | { kind: 'none' }
  | { kind: 'reverted'; intentId: string; relayerTxId: string; error: string }
  | ({ kind: 'broadcast' } & SignedIntentTransaction & { intentId: string; relayerTxId: string })

export interface RecoverableBroadcastRecord {
  id: string
  relayerTxId: string
  txHash: string
  rawTransaction: string
  nonce: number
  status: 'broadcasting' | 'pending_confirmation'
}

export interface PendingConfirmationRecord {
  id: string
  relayerTxId: string
  txHash: string
}

/**
 * Outbox of vote intents, partitioned per chain. Every read/write
 * operation that touches mutable state takes a `chainRef` so two chains
 * never contend for the same row range, advisory lock, or nonce slot.
 */
export interface VoteIntentStore {
  initialize(): Promise<void>
  isReady(): Promise<boolean>
  runExclusive(lockName: string, task: () => Promise<void>): Promise<boolean>
  hasActiveWork(chainRef: ChainRef): Promise<boolean>
  getWorkloadSummary(chainRef: ChainRef): Promise<ChainWorkloadSummary>
  findVoteIntentReceipt(portalElectionId: string, nullifier: string): Promise<VoteIntentReceiptRecord | null>
  enqueueVoteIntent(input: EnqueueVoteIntentInput): Promise<EnqueueVoteIntentResult>
  prepareNextBroadcast(chainRef: ChainRef, input: PrepareNextBroadcastInput): Promise<PrepareNextBroadcastResult>
  getNextNonce(scope: SignerNonceScope): Promise<number | null>
  findRecoverableBroadcastByNonce(scope: SignerNonceScope, nonce: number): Promise<RecoverableBroadcastRecord | null>
  markIntentPendingConfirmation(chainRef: ChainRef, intentId: string, txHash: string): Promise<void>
  markIntentConfirmed(chainRef: ChainRef, txHash: string, blockNumber: number): Promise<void>
  markIntentRevertedByTxHash(chainRef: ChainRef, txHash: string, error: string): Promise<void>
  listRecoverableBroadcasts(chainRef: ChainRef, staleBefore: Date, limit: number): Promise<RecoverableBroadcastRecord[]>
  listPendingConfirmations(chainRef: ChainRef, limit: number): Promise<PendingConfirmationRecord[]>
  readVoteStatus(receipt: RelayerVoteAcceptance): Promise<RelayerVoteStatusResponse | null>
}

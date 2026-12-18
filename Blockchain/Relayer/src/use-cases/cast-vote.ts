import type { ResolvedElectionConfig } from '../domain/types.js'
import { InvalidPayloadError } from '../domain/errors.js'
import type { ReceiptService, SignedRelayerVoteAcceptance } from '../services/receipt.service.js'
import type { VoteIntentReceiptRecord, VoteIntentStore } from '../services/vote-intent-store.service.js'
import { prepareVoteSubmission } from '../services/vote-preparation.service.js'
import { validateVoteSubmissionPayload } from '../services/vote-validator.service.js'

export interface CastVoteLogger {
  phase(name: string, durationMs: number, extra?: Record<string, unknown>): void
}

/**
 * Smallest read-only contract the use-case needs from the resolver.
 * Keeping it as a local interface (rather than depending on the
 * concrete `ElectionResolverService` class) follows the plan's
 * Interface Segregation principle — tests can pass a plain object and
 * future resolvers (e.g. a backend-backed one) plug in the same way.
 */
export interface ElectionResolverPort {
  resolve(portalElectionId: string): Promise<ResolvedElectionConfig>
}

export interface CastVoteDependencies {
  readonly electionResolver: ElectionResolverPort
  readonly voteStore: VoteIntentStore
  readonly receiptService: ReceiptService
  readonly validatePayload?: typeof validateVoteSubmissionPayload
  readonly prepareSubmission?: typeof prepareVoteSubmission
  readonly logger?: CastVoteLogger
}

function buildReceipt(
  receiptService: ReceiptService,
  record: VoteIntentReceiptRecord,
): SignedRelayerVoteAcceptance {
  return receiptService.build({
    receiptId: record.id,
    portalElectionId: record.portalElectionId,
    nullifier: record.nullifier,
    acceptedAt: record.acceptedAt,
    txHash: record.txHash,
  })
}

/**
 * Producer side of the transactional outbox. It validates the canonical
 * vote packet, persists the prepared contract call, and returns a signed
 * polling receipt without doing RPC signing or broadcast work on the HTTP path.
 */
export class CastVote {
  constructor(private readonly deps: CastVoteDependencies) {}

  async execute(rawPayload: unknown): Promise<SignedRelayerVoteAcceptance> {
    const payload = (this.deps.validatePayload ?? validateVoteSubmissionPayload)(rawPayload)

    const existing = await this.deps.voteStore.findVoteIntentReceipt(payload.portalElectionId, payload.nullifier)
    if (existing) {
      return buildReceipt(this.deps.receiptService, existing)
    }

    const resolveStart = Date.now()
    const election = await this.deps.electionResolver.resolve(payload.portalElectionId)
    if (election.state !== 'VOTING') {
      throw new InvalidPayloadError(
        `Election ${payload.portalElectionId} is not accepting votes (state: ${election.state})`,
      )
    }
    this.deps.logger?.phase('resolve', Date.now() - resolveStart, {
      portalElectionId: payload.portalElectionId,
    })

    const prepareStart = Date.now()
    const contractCall = await (this.deps.prepareSubmission ?? prepareVoteSubmission)(payload, {
      voteKeysBundle: election.voteKeysBundle,
    })
    this.deps.logger?.phase('prepare', Date.now() - prepareStart, {
      verified: election.voteKeysBundle !== null,
    })

    const enqueueStart = Date.now()
    const result = await this.deps.voteStore.enqueueVoteIntent({
      portalElectionId: payload.portalElectionId,
      chainRef: election.chainRef,
      chainId: election.chainId,
      electionAddress: election.electionAddress,
      nullifier: payload.nullifier,
      acceptedAt: new Date().toISOString(),
      payload: {
        electionAddress: election.electionAddress,
        contractCall,
      },
    })
    this.deps.logger?.phase('enqueue', Date.now() - enqueueStart, {
      receiptId: result.receipt.id,
      relayerTxId: result.receipt.relayerTxId,
      chainRef: election.chainRef,
      chainId: election.chainId,
      existing: result.kind === 'existing',
    })

    return buildReceipt(this.deps.receiptService, result.receipt)
  }
}

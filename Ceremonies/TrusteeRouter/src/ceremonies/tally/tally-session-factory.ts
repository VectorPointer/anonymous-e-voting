import {
  buildTallySessionConfig,
  type TallyTrusteeInfo,
} from '../../../../../Shared/crypto/tally-contracts.js'
import { CeremonyConflictError } from '../../domain/errors.js'
import type { Logger } from '../../domain/logger.js'
import type { BackendPublisher } from '../../services/backend-publisher.service.js'
import { BesuReader, type ChainReadConfig } from '../../services/besu-reader.service.js'
import type { PartialDecryptionCombiner } from '../../services/partial-decryption-combiner.service.js'
import type { SessionStore } from '../../persistence/session-store.js'
import { BroadcastContextRef, TallySession } from './tally-session.js'

export interface CreateTallySessionInput {
  readonly tallyId: string
  readonly portalElectionId: string
  readonly protocolElectionId: string
  readonly ceremonyId: string
  readonly threshold: number
  readonly candidateCount: number
  readonly maxVoters: number
  readonly chain: ChainReadConfig
  readonly contractAddress: string
  readonly tallyPublicKeyHex: string
  readonly trustees: TallyTrusteeInfo[]
}

export interface TallySessionFactoryDeps {
  readonly combiner: PartialDecryptionCombiner
  readonly sessionStore: SessionStore
  readonly backendPublisher: BackendPublisher | null
  readonly logger: Logger
}

/**
 * Assembles a fully-configured TallySession, including the one-time
 * call into Besu to snapshot the aggregated ciphertexts before the
 * ceremony starts. Doing this outside the ceremony keeps the session
 * object free of I/O dependencies.
 */
export class TallySessionFactory {
  constructor(private readonly deps: TallySessionFactoryDeps) {}

  async create(input: CreateTallySessionInput): Promise<TallySession> {
    const config = buildTallySessionConfig({
      tallyId: input.tallyId,
      protocolElectionId: input.protocolElectionId,
      ceremonyId: input.ceremonyId,
      threshold: input.threshold,
      trustees: input.trustees,
      candidateCount: input.candidateCount,
    })

    this.deps.logger.info('reading tally ciphertexts from chain', {
      tallyId: input.tallyId,
      protocolElectionId: input.protocolElectionId,
      chainRef: input.chain.chainRef,
      chainId: input.chain.chainId,
    })

    const reader = new BesuReader(input.chain)
    const aggregated = await (async () => {
      try {
        return await reader.readAggregatedCiphertexts(
          input.contractAddress,
          input.candidateCount,
        )
      } finally {
        reader.destroy()
      }
    })()
    if (aggregated.voteCount < 1) {
      throw new CeremonyConflictError(
        `cannot start tally: contract ${input.contractAddress} has 0 confirmed on-chain votes`,
      )
    }
    const maxVoters = Math.max(input.maxVoters, aggregated.voteCount)

    return new TallySession({
      config,
      portalElectionId: input.portalElectionId,
      aggregatedCiphertextsFlat: aggregated.sumsFlat,
      tallyPublicKeyHex: input.tallyPublicKeyHex,
      maxVoters,
      combiner: this.deps.combiner,
      sessionStore: this.deps.sessionStore,
      backendPublisher: this.deps.backendPublisher,
      logger: this.deps.logger,
      broadcastContext: new BroadcastContextRef(),
    })
  }
}

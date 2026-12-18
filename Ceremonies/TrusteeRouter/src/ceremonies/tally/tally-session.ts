import * as cryptoCore from 'crypto-core'
import {
  buildTallyPublicArtifact,
  buildTallyResult,
  type TallyResult,
  type TallySessionConfig,
  type TallySessionSnapshot,
} from '../../../../../Shared/crypto/tally-contracts.js'
import type { Logger } from '../../domain/logger.js'
import { ProtocolViolationError } from '../../domain/errors.js'
import type { BackendPublisher } from '../../services/backend-publisher.service.js'
import type { PartialDecryptionCombiner } from '../../services/partial-decryption-combiner.service.js'
import type { SessionStore } from '../../persistence/session-store.js'
import {
  createServerEnvelope,
  isRecord,
  type RouterEnvelope,
} from '../../transport/envelope.js'
import type { CeremonySession, SessionJoinContext } from '../ceremony-session.js'

const POINT_BYTES = 64
const PROOF_BYTES = 128
const HEX_POINT_CHARS = POINT_BYTES * 2
const HEX_PROOF_CHARS = PROOF_BYTES * 2

const thresholdOps = new cryptoCore.ThresholdOps()

type TallyPhase =
  | 'WAITING'
  | 'PARTIAL_DECRYPTION'
  | 'COMBINING'
  | 'COMPLETE'
  | 'ABORTED'

interface TrusteeSlot {
  readonly trusteeId: string
  readonly trusteeIndex: number
  readonly allowedIps: string[]
  readonly operationalPublicKey: string
  connected: boolean
  remoteIp: string | null
  partialDecryptions: Uint8Array[] | null
  shareCorrectnessProofs: Uint8Array[] | null
}

export interface TallySessionDeps {
  readonly config: TallySessionConfig
  readonly portalElectionId: string
  readonly aggregatedCiphertextsFlat: Uint8Array
  readonly tallyPublicKeyHex: string
  readonly maxVoters: number
  readonly combiner: PartialDecryptionCombiner
  readonly sessionStore: SessionStore
  readonly backendPublisher: BackendPublisher | null
  readonly logger: Logger
  readonly broadcastContext: BroadcastContextRef
}

/**
 * Mutable handle the factory uses to hand the live WsSessionRouter
 * broadcast functions to the session AFTER registration. Avoids circular
 * wiring during construction.
 */
export class BroadcastContextRef {
  private ctx: SessionJoinContext | null = null

  bind(ctx: SessionJoinContext): void { this.ctx = ctx }
  reset(): void { this.ctx = null }
  get(): SessionJoinContext {
    if (!this.ctx) {
      throw new Error('broadcast context has not been bound yet')
    }
    return this.ctx
  }
}

/**
 * Stateful Threshold-Decryption ceremony coordinator.
 *
 * Protocol (see SPEC §3.11):
 *   1. Each authorised trustee opens a WebSocket to the router and
 *      sends TALLY_JOIN authenticated by source IP.
 *   2. Once every expected trustee has joined, the router broadcasts
 *      TALLY_START with the aggregated ciphertexts read from Besu.
 *   3. Each trustee returns PARTIAL_DECRYPTION carrying one partial
 *      decryption + Schnorr proof per candidate. The router verifies
 *      every proof server-side and rebroadcasts (non-secret material).
 *   4. As soon as at least `threshold` valid partials are collected,
 *      the router combines them in a single crypto-core call that
 *      performs the Lagrange combination and DLOG WITHOUT ever
 *      materialising `sk_tally`, and publishes TALLY_COMPLETE plus
 *      the canonical result to the backend.
 */
export class TallySession implements CeremonySession {
  readonly sessionId: string
  readonly kind = 'tally' as const

  private readonly slots = new Map<string, TrusteeSlot>()
  private phase: TallyPhase = 'WAITING'
  private connectedCount = 0
  private completedAt: string | null = null
  private resultHash: string | null = null
  private tallyResult: TallyResult | null = null

  constructor(private readonly deps: TallySessionDeps) {
    this.sessionId = deps.config.tallyId
    for (const trustee of deps.config.trustees) {
      this.slots.set(trustee.trusteeId, {
        trusteeId: trustee.trusteeId,
        trusteeIndex: trustee.trusteeIndex,
        allowedIps: trustee.allowedIps,
        operationalPublicKey: trustee.operationalPublicKey,
        connected: false,
        remoteIp: null,
        partialDecryptions: null,
        shareCorrectnessProofs: null,
      })
    }
    this.persist()
  }

  // ── CeremonySession ──────────────────────────────────────────────────────

  onJoin(envelope: RouterEnvelope, context: SessionJoinContext): string {
    if (this.phase === 'COMPLETE' || this.phase === 'ABORTED') {
      throw new ProtocolViolationError('tally session has already ended')
    }
    if (envelope.kind !== 'TALLY_JOIN') {
      throw new ProtocolViolationError(`expected TALLY_JOIN, got ${envelope.kind}`)
    }

    const slot = this.slots.get(envelope.senderId)
    if (!slot) {
      throw new ProtocolViolationError(`unauthorised trustee: ${envelope.senderId}`)
    }
    if (!slot.allowedIps.includes(context.remoteIp)) {
      throw new ProtocolViolationError(
        `unauthorised IP ${context.remoteIp} for trustee ${slot.trusteeId}`,
      )
    }
    if (!isRecord(envelope.payload)) {
      throw new ProtocolViolationError('TALLY_JOIN payload must be an object')
    }
    const payloadIndex = Number((envelope.payload as { trusteeIndex?: unknown }).trusteeIndex)
    if (payloadIndex !== slot.trusteeIndex) {
      throw new ProtocolViolationError(
        `trusteeIndex mismatch for ${slot.trusteeId}`,
      )
    }

    this.deps.broadcastContext.bind(context)

    if (!slot.connected) {
      slot.connected = true
      this.connectedCount += 1
    }
    slot.remoteIp = context.remoteIp

    this.deps.logger.info('trustee joined tally', {
      sessionId: this.sessionId,
      trusteeId: slot.trusteeId,
      remoteIp: context.remoteIp,
      connectedCount: this.connectedCount,
      trusteeCount: this.slots.size,
    })

    if (this.phase === 'WAITING' && this.connectedCount === this.slots.size) {
      this.startCeremony()
    } else if (this.phase === 'PARTIAL_DECRYPTION') {
      // Late joiner in the same phase (reconnection): resend TALLY_START
      // so they can re-upload their partials without replaying the whole
      // connect dance.
      const start = this.buildStartEnvelope()
      context.sendTo(slot.trusteeId, start)
    }

    this.persist()
    return slot.trusteeId
  }

  onMessage(envelope: RouterEnvelope): void {
    switch (envelope.kind) {
      case 'PARTIAL_DECRYPTION':
        this.handlePartialDecryption(envelope)
        break
      case 'DECRYPTION_ACK':
        // Non-fatal acknowledgement — logged only.
        this.deps.logger.info('decryption ack', {
          sessionId: this.sessionId,
          trusteeId: envelope.senderId,
        })
        break
      default:
        throw new ProtocolViolationError(
          `unexpected envelope kind for tally: ${envelope.kind}`,
        )
    }
  }

  onDisconnect(trusteeId: string): void {
    const slot = this.slots.get(trusteeId)
    if (!slot || !slot.connected) return
    slot.connected = false
    slot.remoteIp = null
    this.connectedCount -= 1
    this.deps.logger.info('trustee disconnected', {
      sessionId: this.sessionId,
      trusteeId,
      remainingConnections: this.connectedCount,
    })
    this.persist()
  }

  snapshot(): TallySessionSnapshot {
    return {
      tallyId: this.deps.config.tallyId,
      protocolElectionId: this.deps.config.protocolElectionId,
      ceremonyId: this.deps.config.ceremonyId,
      threshold: this.deps.config.threshold,
      trusteeCount: this.deps.config.trusteeCount,
      candidateCount: this.deps.config.candidateCount,
      currentRound: this.phaseToRoundNumber(),
      tallyPublicKey: this.deps.tallyPublicKeyHex,
      participatingTrusteeIds: [...this.slots.values()]
        .filter((slot) => slot.partialDecryptions !== null)
        .map((slot) => slot.trusteeId)
        .sort(),
      completedAt: this.completedAt,
      resultHash: this.resultHash,
      updatedAt: new Date().toISOString(),
    }
  }

  isTerminal(): boolean {
    return this.phase === 'COMPLETE' || this.phase === 'ABORTED'
  }

  getResult(): TallyResult | null {
    return this.tallyResult
  }

  // ── Protocol steps ───────────────────────────────────────────────────────

  private startCeremony(): void {
    this.phase = 'PARTIAL_DECRYPTION'
    this.deps.logger.info('all trustees joined; starting tally', {
      sessionId: this.sessionId,
    })
    const envelope = this.buildStartEnvelope()
    this.deps.broadcastContext.get().broadcast(envelope)
  }

  private buildStartEnvelope(): RouterEnvelope {
    const aggregatedHex: string[] = []
    for (let c = 0; c < this.deps.config.candidateCount; c += 1) {
      const offset = c * 4 * 32
      const slice = this.deps.aggregatedCiphertextsFlat.slice(offset, offset + 4 * 32)
      aggregatedHex.push(`0x${Buffer.from(slice).toString('hex')}`)
    }
    return createServerEnvelope(
      this.sessionId,
      'TALLY_START',
      1,
      {
        protocolElectionId: this.deps.config.protocolElectionId,
        candidateCount: this.deps.config.candidateCount,
        threshold: this.deps.config.threshold,
        trusteeCount: this.deps.config.trusteeCount,
        maxVoters: this.deps.maxVoters,
        aggregatedCiphertextsHex: aggregatedHex,
        tallyPublicKey: this.deps.tallyPublicKeyHex,
        trustees: [...this.slots.values()]
          .sort((l, r) => l.trusteeIndex - r.trusteeIndex)
          .map((slot) => ({
            trusteeId: slot.trusteeId,
            trusteeIndex: slot.trusteeIndex,
            operationalPublicKey: slot.operationalPublicKey,
          })),
      },
    )
  }

  private handlePartialDecryption(envelope: RouterEnvelope): void {
    if (this.phase !== 'PARTIAL_DECRYPTION') {
      throw new ProtocolViolationError(
        `PARTIAL_DECRYPTION not allowed in phase ${this.phase}`,
      )
    }
    const slot = this.slots.get(envelope.senderId)
    if (!slot) {
      throw new ProtocolViolationError(`unknown trustee ${envelope.senderId}`)
    }
    if (slot.partialDecryptions !== null) {
      throw new ProtocolViolationError(
        `duplicate PARTIAL_DECRYPTION from ${slot.trusteeId}`,
      )
    }

    const parsed = parsePartialDecryptionPayload(
      envelope.payload,
      slot.trusteeId,
      slot.trusteeIndex,
      this.deps.config.candidateCount,
    )

    // Verify every Schnorr share-correctness proof before we accept the
    // contribution. A bad proof is cheap to detect here and saves us a
    // wasted combine+DLOG pass.
    const protocolElectionIdBytes = new TextEncoder().encode(this.deps.config.protocolElectionId)
    for (let c = 0; c < this.deps.config.candidateCount; c += 1) {
      const aggregatedR = this.deps.aggregatedCiphertextsFlat.slice(
        c * 4 * 32,
        c * 4 * 32 + POINT_BYTES,
      )
      const valid = thresholdOps.verifyShareCorrectnessProof(
        parsed.shareCorrectnessProofs[c],
        parsed.partialDecryptions[c],
        aggregatedR,
        protocolElectionIdBytes,
        slot.trusteeId,
      ) as boolean
      if (!valid) {
        const reason = `invalid share correctness proof from ${slot.trusteeId} for candidate ${c}`
        // Abort the session so it becomes terminal and can be replaced by a
        // fresh tally attempt — otherwise the failed session lingers in
        // PARTIAL_DECRYPTION forever and POST /api/v1/tally returns 409.
        this.abort(reason)
        throw new ProtocolViolationError(reason)
      }
    }

    slot.partialDecryptions = parsed.partialDecryptions
    slot.shareCorrectnessProofs = parsed.shareCorrectnessProofs

    this.deps.logger.info('partial decryption accepted', {
      sessionId: this.sessionId,
      trusteeId: slot.trusteeId,
      received: this.countContributed(),
      threshold: this.deps.config.threshold,
    })

    // Rebroadcast to the other trustees so they get a copy for their
    // own audit/verification. The payload contains only public points
    // and proofs, never secrets.
    this.deps.broadcastContext.get().broadcast(envelope, slot.trusteeId)

    this.persist()

    if (this.countContributed() >= this.deps.config.threshold) {
      void this.completeCeremony().catch((error) => {
        this.deps.logger.error('tally completion failed', {
          sessionId: this.sessionId,
          error: error instanceof Error ? error.message : String(error),
        })
        this.abort(`tally completion failed: ${error instanceof Error ? error.message : String(error)}`)
      })
    }
  }

  private async completeCeremony(): Promise<void> {
    if (this.phase !== 'PARTIAL_DECRYPTION') return
    this.phase = 'COMBINING'

    const contributors = [...this.slots.values()]
      .filter((slot) => slot.partialDecryptions !== null)
      .sort((l, r) => l.trusteeIndex - r.trusteeIndex)
      .slice(0, this.deps.config.threshold)

    const trusteeIndexes = contributors.map((slot) => slot.trusteeIndex)
    const lagrangeFlat = this.deps.combiner.computeLagrangeCoefficientsFlat(trusteeIndexes)

    const partialsFlat = new Uint8Array(
      contributors.length * this.deps.config.candidateCount * POINT_BYTES,
    )
    contributors.forEach((slot, participantIdx) => {
      const partials = slot.partialDecryptions!
      for (let c = 0; c < this.deps.config.candidateCount; c += 1) {
        const offset = (participantIdx * this.deps.config.candidateCount + c) * POINT_BYTES
        partialsFlat.set(partials[c], offset)
      }
    })

    const { votesPerCandidate } = this.deps.combiner.combine({
      aggregatedCiphertextsFlat: this.deps.aggregatedCiphertextsFlat,
      partialsByParticipantFlat: partialsFlat,
      lagrangeCoefficientsFlat: lagrangeFlat,
      participantCount: contributors.length,
      candidateCount: this.deps.config.candidateCount,
      maxVoters: this.deps.maxVoters,
    })

    const completedAt = new Date().toISOString()
    const result = buildTallyResult({
      protocolElectionId: this.deps.config.protocolElectionId,
      tallyId: this.deps.config.tallyId,
      candidateCount: this.deps.config.candidateCount,
      votes: votesPerCandidate,
      threshold: this.deps.config.threshold,
      requiredTrustees: this.deps.config.threshold,
      participatingTrustees: contributors.length,
      completedAt,
    })

    const artifact = buildTallyPublicArtifact({
      protocolElectionId: this.deps.config.protocolElectionId,
      tallyId: this.deps.config.tallyId,
      ceremonyId: this.deps.config.ceremonyId,
      candidateCount: this.deps.config.candidateCount,
      threshold: this.deps.config.threshold,
      trusteeCount: this.deps.config.trusteeCount,
      trustees: [...this.slots.values()]
        .sort((l, r) => l.trusteeIndex - r.trusteeIndex)
        .map((slot) => ({
          trusteeId: slot.trusteeId,
          trusteeIndex: slot.trusteeIndex,
          operationalPublicKey: slot.operationalPublicKey,
          allowedIps: slot.allowedIps,
        })),
      tallyPublicKey: this.deps.tallyPublicKeyHex,
      partialDecryptions: contributors.flatMap((slot) => {
        const decryptions = slot.partialDecryptions!
        const proofs = slot.shareCorrectnessProofs!
        return decryptions.map((partial, candidateIndex) => ({
          trusteeId: slot.trusteeId,
          trusteeIndex: slot.trusteeIndex,
          candidateIndex,
          partialDecryptionHex: `0x${Buffer.from(partial).toString('hex')}`,
          shareCorrectnessProofHex: `0x${Buffer.from(proofs[candidateIndex]).toString('hex')}`,
        }))
      }),
      completedAt,
    })

    this.tallyResult = result
    this.resultHash = result.resultHash
    this.completedAt = completedAt
    this.phase = 'COMPLETE'

    this.deps.sessionStore.saveArtifact('tally', this.sessionId, 'result', result)
    this.deps.sessionStore.saveArtifact('tally', this.sessionId, 'public-artifact', artifact)

    this.deps.broadcastContext.get().broadcast(createServerEnvelope(
      this.sessionId,
      'TALLY_COMPLETE',
      2,
      {
        status: 'success',
        resultHash: result.resultHash,
        tallyHash: artifact.artifactHash,
        participatingTrustees: contributors.length,
      },
    ))

    this.deps.logger.info('tally complete', {
      sessionId: this.sessionId,
      participating: contributors.length,
      resultHash: result.resultHash,
    })

    if (this.deps.backendPublisher) {
      try {
        const outcome = await this.deps.backendPublisher.publishTallyResult(
          this.deps.portalElectionId,
          result,
        )
        this.deps.logger.info('backend publish outcome', {
          sessionId: this.sessionId,
          status: outcome.status,
          reason: outcome.reason,
        })
      } catch (error) {
        this.deps.logger.error('backend publish failed (result stays on disk)', {
          sessionId: this.sessionId,
          error: error instanceof Error ? error.message : String(error),
        })
      }
    }

    this.persist()
  }

  private abort(reason: string): void {
    if (this.phase === 'COMPLETE' || this.phase === 'ABORTED') return
    this.phase = 'ABORTED'
    this.deps.broadcastContext.get().broadcast(createServerEnvelope(
      this.sessionId,
      'TALLY_ABORT',
      -1,
      { reason },
    ))
    this.persist()
  }

  private countContributed(): number {
    let contributed = 0
    for (const slot of this.slots.values()) {
      if (slot.partialDecryptions !== null) contributed += 1
    }
    return contributed
  }

  private phaseToRoundNumber(): number {
    switch (this.phase) {
      case 'WAITING': return 0
      case 'PARTIAL_DECRYPTION': return 1
      case 'COMBINING': return 2
      case 'COMPLETE': return 3
      case 'ABORTED': return -1
    }
  }

  private persist(): void {
    this.deps.sessionStore.saveSnapshot('tally', this.sessionId, this.snapshot())
  }
}

// ── Payload parsing ────────────────────────────────────────────────────────

interface ParsedPartialDecryptionPayload {
  partialDecryptions: Uint8Array[]
  shareCorrectnessProofs: Uint8Array[]
}

function parsePartialDecryptionPayload(
  payload: Record<string, unknown>,
  expectedTrusteeId: string,
  expectedTrusteeIndex: number,
  expectedCandidateCount: number,
): ParsedPartialDecryptionPayload {
  if (payload.trusteeId !== expectedTrusteeId) {
    throw new ProtocolViolationError('partial decryption payload.trusteeId mismatch')
  }
  if (payload.trusteeIndex !== expectedTrusteeIndex) {
    throw new ProtocolViolationError('partial decryption payload.trusteeIndex mismatch')
  }
  if (!Array.isArray(payload.decryptions)) {
    throw new ProtocolViolationError('partial decryption payload.decryptions must be an array')
  }
  if (payload.decryptions.length !== expectedCandidateCount) {
    throw new ProtocolViolationError(
      `expected ${expectedCandidateCount} partial decryptions, got ${payload.decryptions.length}`,
    )
  }

  const partialDecryptions: Uint8Array[] = []
  const shareCorrectnessProofs: Uint8Array[] = []
  for (let c = 0; c < expectedCandidateCount; c += 1) {
    const entry = payload.decryptions[c]
    if (!isRecord(entry)) {
      throw new ProtocolViolationError(`decryptions[${c}] must be an object`)
    }
    if (entry.candidateIndex !== c) {
      throw new ProtocolViolationError(
        `decryptions[${c}].candidateIndex must equal ${c}`,
      )
    }
    if (typeof entry.partialDecryptionHex !== 'string'
      || !/^0x[0-9a-fA-F]+$/.test(entry.partialDecryptionHex)
      || entry.partialDecryptionHex.length !== HEX_POINT_CHARS + 2) {
      throw new ProtocolViolationError(
        `decryptions[${c}].partialDecryptionHex must be a ${POINT_BYTES}-byte hex string`,
      )
    }
    if (typeof entry.shareCorrectnessProofHex !== 'string'
      || !/^0x[0-9a-fA-F]+$/.test(entry.shareCorrectnessProofHex)
      || entry.shareCorrectnessProofHex.length !== HEX_PROOF_CHARS + 2) {
      throw new ProtocolViolationError(
        `decryptions[${c}].shareCorrectnessProofHex must be a ${PROOF_BYTES}-byte hex string`,
      )
    }

    partialDecryptions.push(new Uint8Array(
      Buffer.from(entry.partialDecryptionHex.slice(2), 'hex'),
    ))
    shareCorrectnessProofs.push(new Uint8Array(
      Buffer.from(entry.shareCorrectnessProofHex.slice(2), 'hex'),
    ))
  }

  return { partialDecryptions, shareCorrectnessProofs }
}

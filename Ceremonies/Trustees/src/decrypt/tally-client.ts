/**
 * Tally Node — trustee-side client that participates in the
 * Threshold-Decryption ceremony hosted by the TrusteeRouter.
 *
 * Lifecycle (mirrors the DKG TrusteeNode but for a different protocol):
 *   1. Opens a WebSocket to the router from the trustee's machine
 *      (trustees never accept inbound connections — they connect OUT).
 *   2. Sends TALLY_JOIN, authenticated by the router via source IP.
 *   3. On TALLY_START, loads its local DKG share from disk, converts
 *      it to a BN254 tally key, and for every candidate computes a
 *      partial decryption point and a Schnorr share-correctness proof
 *      — entirely locally, the share never leaves the process.
 *   4. Publishes the batch back to the router as PARTIAL_DECRYPTION.
 *   5. Waits for TALLY_COMPLETE (the router combines ≥t partials and
 *      publishes the final result).
 *
 * This node computes partial decryptions strictly with the LOCAL share
 * — unlike the old `localhost-tally.ts` script, which violated SPEC
 * §3.11 by centralising every trustee's secret on one host.
 */
import * as cryptoCore from 'crypto-core'
import WebSocket from 'ws'
import { bytesToHex, hexToBytes } from '../../../../Shared/crypto/dkg-contracts.js'
import type {
  TallyRelayEnvelope,
  TallyStartPayload,
  TallyCompletePayload,
  PartialDecryptionPayload,
  PartialDecryptionEntry,
  TallyEnvelopeKind,
} from '../../../../Shared/crypto/tally-contracts.js'
import {
  buildClientEnvelope,
  isRecord,
  parseRelayEnvelope,
} from '../../../../Shared/transport/relay-envelope.js'
import * as thresholdOps from './operations.js'
import type { LocalStore } from '../storage/local-store.js'

const POINT_BYTES = 64

const dkg = new cryptoCore.DkgCeremony()

export interface TallyNodeConfig {
  readonly routerUrl: string
  readonly tallyId: string
  readonly protocolElectionId: string
  readonly ceremonyId: string
  readonly trusteeId: string
  readonly trusteeIndex: number
  readonly threshold: number
  readonly trusteeCount: number
  readonly candidateCount: number
  readonly sourceIp?: string
  readonly store: LocalStore
}

export interface TallyNodeResult {
  readonly tallyId: string
  readonly resultHash: string
  readonly tallyHash: string
  readonly participatingTrustees: number
  readonly completedAt: string
}

function parseEnvelope(raw: unknown): TallyRelayEnvelope {
  return parseRelayEnvelope<TallyEnvelopeKind>(raw) as TallyRelayEnvelope
}

export class TallyNode {
  private readonly config: TallyNodeConfig
  private ws: WebSocket | null = null
  private settled = false
  private resolveResult: ((result: TallyNodeResult) => void) | null = null
  private rejectResult: ((err: Error) => void) | null = null
  private tallyKeyBytes: Uint8Array | null = null

  constructor(config: TallyNodeConfig) {
    this.config = config
  }

  run(): Promise<TallyNodeResult> {
    return new Promise((resolve, reject) => {
      this.resolveResult = resolve
      this.rejectResult = reject

      const options = this.config.sourceIp ? { localAddress: this.config.sourceIp } : undefined
      this.ws = options
        ? new WebSocket(this.config.routerUrl, options)
        : new WebSocket(this.config.routerUrl)

      this.ws.on('open', () => {
        console.log(`[tally:${this.config.trusteeId}] connected to router`)
        this.sendJoin()
      })
      this.ws.on('message', (data) => {
        try {
          const parsed = JSON.parse(data.toString()) as unknown
          if (isRecord(parsed) && typeof parsed.error === 'string') {
            throw new Error(`router error: ${parsed.error}`)
          }
          const envelope = parseEnvelope(parsed)
          this.handle(envelope)
        } catch (error) {
          this.fail(error instanceof Error ? error : new Error(String(error)))
        }
      })
      this.ws.on('error', (error) => {
        console.error(`[tally:${this.config.trusteeId}] ws error: ${error.message}`)
        this.fail(error)
      })
      this.ws.on('close', () => {
        if (!this.settled) {
          this.fail(new Error('router closed the connection before tally completion'))
        }
      })
    })
  }

  // ── Protocol ─────────────────────────────────────────────────────────────

  private sendJoin(): void {
    this.send(buildClientEnvelope<TallyEnvelopeKind>({
      sessionId: this.config.tallyId,
      round: 0,
      senderId: this.config.trusteeId,
      kind: 'TALLY_JOIN',
      payload: {
        trusteeIndex: this.config.trusteeIndex,
      },
    }) as TallyRelayEnvelope)
  }

  private handle(envelope: TallyRelayEnvelope): void {
    if (envelope.sessionId !== this.config.tallyId) {
      throw new Error(`unexpected sessionId ${envelope.sessionId}`)
    }
    switch (envelope.kind) {
      case 'TALLY_START':
        this.handleTallyStart(envelope.payload as unknown as TallyStartPayload)
        break
      case 'TALLY_ABORT': {
        const reason = isRecord(envelope.payload) && typeof envelope.payload.reason === 'string'
          ? envelope.payload.reason
          : 'unknown'
        throw new Error(`tally aborted: ${reason}`)
      }
      case 'PARTIAL_DECRYPTION':
        // Router rebroadcasts peers' partials for audit. We don't need to
        // verify them ourselves (the router already verified, and the
        // combined result will be checked via resultHash).
        break
      case 'TALLY_COMPLETE':
        this.handleTallyComplete(envelope.payload as unknown as TallyCompletePayload)
        break
      default:
        break
    }
  }

  private handleTallyStart(payload: TallyStartPayload): void {
    if (payload.candidateCount !== this.config.candidateCount) {
      throw new Error(
        `candidateCount mismatch: router=${payload.candidateCount}, local=${this.config.candidateCount}`,
      )
    }
    if (payload.threshold !== this.config.threshold
      || payload.trusteeCount !== this.config.trusteeCount) {
      throw new Error('threshold/trusteeCount mismatch between router and local configuration')
    }

    console.log(`[tally:${this.config.trusteeId}] TALLY_START received`)

    const tallyKey = this.loadTallyKey()
    const decryptions = this.computeDecryptionsAndProofs(tallyKey, payload.aggregatedCiphertextsHex)

    const pdPayload: PartialDecryptionPayload = {
      trusteeId: this.config.trusteeId,
      trusteeIndex: this.config.trusteeIndex,
      decryptions,
    }
    this.send(buildClientEnvelope<TallyEnvelopeKind>({
      sessionId: this.config.tallyId,
      round: 2,
      senderId: this.config.trusteeId,
      kind: 'PARTIAL_DECRYPTION',
      payload: pdPayload as unknown as Record<string, unknown>,
    }) as TallyRelayEnvelope)
    console.log(
      `[tally:${this.config.trusteeId}] sent ${decryptions.length} partial decryptions`,
    )
  }

  private handleTallyComplete(payload: TallyCompletePayload): void {
    if (payload.status !== 'success') {
      throw new Error(`tally status: ${payload.status}`)
    }
    if (this.tallyKeyBytes) {
      this.tallyKeyBytes.fill(0)
      this.tallyKeyBytes = null
    }
    this.succeed({
      tallyId: this.config.tallyId,
      resultHash: payload.resultHash,
      tallyHash: payload.tallyHash,
      participatingTrustees: payload.participatingTrustees,
      completedAt: new Date().toISOString(),
    })
  }

  // ── Crypto ───────────────────────────────────────────────────────────────

  /**
   * Loads the trustee's DKG local secret share from disk and converts it
   * into the BN254 `Fr` form that the tally primitives expect. This is
   * the ONE call where secret material is in memory — we zero it out as
   * soon as the partials are produced.
   */
  private loadTallyKey(): Uint8Array {
    const artifact = this.config.store.loadLocalSecret(
      this.config.ceremonyId,
      this.config.trusteeId,
    )
    if (!artifact) {
      throw new Error(
        `local secret share not found for trustee ${this.config.trusteeId} `
        + `under ceremony ${this.config.ceremonyId}. Run the DKG ceremony first.`,
      )
    }
    const shareBytes = new Uint8Array(hexToBytes(artifact.localSecretShare))
    const tallyKey = new Uint8Array(dkg.shareToTallyKey(shareBytes))
    this.tallyKeyBytes = tallyKey
    return tallyKey
  }

  private computeDecryptionsAndProofs(
    tallyKey: Uint8Array,
    aggregatedCiphertextsHex: string[],
  ): PartialDecryptionEntry[] {
    if (aggregatedCiphertextsHex.length !== this.config.candidateCount) {
      throw new Error(
        `aggregatedCiphertextsHex length mismatch: expected `
        + `${this.config.candidateCount}, got ${aggregatedCiphertextsHex.length}`,
      )
    }

    const entries: PartialDecryptionEntry[] = []
    for (let c = 0; c < this.config.candidateCount; c += 1) {
      const ctBytes = new Uint8Array(hexToBytes(aggregatedCiphertextsHex[c]))
      if (ctBytes.length < POINT_BYTES) {
        throw new Error(
          `aggregatedCiphertextsHex[${c}] must contain at least ${POINT_BYTES} bytes (ΣR)`,
        )
      }
      const aggregatedR = ctBytes.slice(0, POINT_BYTES)
      const partialDecryption = thresholdOps.computePartialDecryption(tallyKey, aggregatedR)
      const proof = thresholdOps.generateShareCorrectnessProof(
        tallyKey,
        partialDecryption,
        aggregatedR,
        this.config.protocolElectionId,
        this.config.trusteeId,
      )

      entries.push({
        candidateIndex: c,
        partialDecryptionHex: bytesToHex(partialDecryption),
        shareCorrectnessProofHex: bytesToHex(proof),
      })
    }
    return entries
  }

  // ── Helpers ──────────────────────────────────────────────────────────────

  private send(envelope: TallyRelayEnvelope): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(envelope))
    }
  }

  private succeed(result: TallyNodeResult): void {
    if (this.settled) return
    this.settled = true
    this.ws?.close()
    this.resolveResult?.(result)
  }

  private fail(error: Error): void {
    if (this.settled) return
    this.settled = true
    this.ws?.close()
    if (this.tallyKeyBytes) {
      this.tallyKeyBytes.fill(0)
      this.tallyKeyBytes = null
    }
    this.rejectResult?.(error)
  }
}

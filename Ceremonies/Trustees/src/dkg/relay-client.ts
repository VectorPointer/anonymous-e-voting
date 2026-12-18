/**
 * Relay Client — trustee-side WebSocket client for the DKG relay.
 *
 * Connects to the Isego relay, sends/receives envelopes, and drives
 * the DKG ceremony through the DkgCeremony domain object.
 */
import { readFileSync } from 'node:fs'
import WebSocket from 'ws'
import type { ClientOptions } from 'ws'
import {
  buildTrusteeLocalSecretArtifact,
  buildTrusteePublicArtifact,
  bytesToHex,
} from '../../../../Shared/crypto/dkg-contracts.js'
import type {
  EnvelopeKind,
  TrusteeLocalSecretArtifact,
  TrusteePublicArtifact,
  TrusteeRelayEnvelope,
} from '../../../../Shared/crypto/dkg-contracts.js'
import {
  buildClientEnvelope,
  isRecord,
  parseRelayEnvelope,
} from '../../../../Shared/transport/relay-envelope.js'
import * as dkgOps from './operations.js'
import type { OperationalKeypair } from './operations.js'
import { DkgCeremony } from './dkg-ceremony.js'
import type { CeremonyConfig, CeremonyResult } from './dkg-ceremony.js'
import type {
  CeremonyCompletePayload,
  CommitmentPayload,
  EncryptedSharePayload,
  SessionStartPayload,
  ShareAckPayload,
  TrusteeRuntimeCheckpoint,
  TrusteeRegistration,
} from '../shared/types.js'
import type { BackendArtifactImportResult } from './artifact-publisher.js'
import { BackendArtifactPublisher } from './artifact-publisher.js'
import { LocalStore } from '../storage/local-store.js'

interface RelayErrorMessage {
  error: string
}

export interface TrusteeNodeConfig {
  relayUrl: string
  ceremonyId: string
  protocolElectionId: string
  trusteeId: string
  trusteeIndex: number
  threshold: number
  trusteeCount: number
  sourceIp?: string
  store?: LocalStore
  backendArtifactPublisher?: BackendArtifactPublisher | null
}

export interface TrusteeNodeResult {
  publicArtifact: TrusteePublicArtifact
  localSecretArtifact: TrusteeLocalSecretArtifact
  publicArtifactPath: string | null
  localSecretArtifactPath: string | null
  backendImport: BackendArtifactImportResult | null
}

function parseRelayErrorMessage(payload: unknown): RelayErrorMessage | null {
  if (!isRecord(payload) || typeof payload.error !== 'string') {
    return null
  }

  return { error: payload.error }
}

function parseEnvelope(payload: unknown): TrusteeRelayEnvelope {
  return parseRelayEnvelope<EnvelopeKind>(payload) as TrusteeRelayEnvelope
}

function parseSessionStartPayload(payload: Record<string, unknown>): SessionStartPayload {
  if (!Number.isInteger(payload.threshold) || Number(payload.threshold) < 1) {
    throw new Error('SESSION_START payload.threshold must be a positive integer')
  }
  if (!Number.isInteger(payload.trusteeCount) || Number(payload.trusteeCount) < 1) {
    throw new Error('SESSION_START payload.trusteeCount must be a positive integer')
  }
  if (!Array.isArray(payload.trustees)) {
    throw new Error('SESSION_START payload.trustees must be an array')
  }

  const trustees = payload.trustees.map((value, index) => {
    if (!isRecord(value)) {
      throw new Error(`SESSION_START payload.trustees[${index}] must be an object`)
    }
    if (typeof value.trusteeId !== 'string' || value.trusteeId.trim().length === 0) {
      throw new Error(`SESSION_START payload.trustees[${index}].trusteeId is required`)
    }
    if (!Number.isInteger(value.trusteeIndex) || Number(value.trusteeIndex) < 1) {
      throw new Error(`SESSION_START payload.trustees[${index}].trusteeIndex must be a positive integer`)
    }
    if (typeof value.operationalPublicKey !== 'string' || !value.operationalPublicKey.startsWith('0x')) {
      throw new Error(`SESSION_START payload.trustees[${index}].operationalPublicKey must be a 0x-prefixed hex string`)
    }

    return {
      trusteeId: value.trusteeId,
      trusteeIndex: Number(value.trusteeIndex),
      operationalPublicKey: value.operationalPublicKey,
    }
  })

  return {
    threshold: Number(payload.threshold),
    trusteeCount: Number(payload.trusteeCount),
    trustees,
  }
}

function parseCommitmentPayload(payload: Record<string, unknown>): CommitmentPayload {
  if (typeof payload.trusteeId !== 'string' || payload.trusteeId.trim().length === 0) {
    throw new Error('VSS_COMMITMENT payload.trusteeId is required')
  }
  if (!Number.isInteger(payload.trusteeIndex) || Number(payload.trusteeIndex) < 1) {
    throw new Error('VSS_COMMITMENT payload.trusteeIndex must be a positive integer')
  }
  if (!Array.isArray(payload.commitmentsHex) || payload.commitmentsHex.length === 0) {
    throw new Error('VSS_COMMITMENT payload.commitmentsHex must be a non-empty array')
  }

  const commitmentsHex = payload.commitmentsHex.map((value, index) => {
    if (typeof value !== 'string' || !value.startsWith('0x')) {
      throw new Error(`VSS_COMMITMENT payload.commitmentsHex[${index}] must be a 0x-prefixed hex string`)
    }

    return value
  })

  return {
    trusteeId: payload.trusteeId,
    trusteeIndex: Number(payload.trusteeIndex),
    commitmentsHex,
  }
}

function parseEncryptedSharePayload(payload: Record<string, unknown>): EncryptedSharePayload {
  if (typeof payload.fromTrusteeId !== 'string' || payload.fromTrusteeId.trim().length === 0) {
    throw new Error('ENCRYPTED_SHARE payload.fromTrusteeId is required')
  }
  if (!Number.isInteger(payload.fromTrusteeIndex) || Number(payload.fromTrusteeIndex) < 1) {
    throw new Error('ENCRYPTED_SHARE payload.fromTrusteeIndex must be a positive integer')
  }
  if (typeof payload.encryptedShareHex !== 'string' || !payload.encryptedShareHex.startsWith('0x')) {
    throw new Error('ENCRYPTED_SHARE payload.encryptedShareHex must be a 0x-prefixed hex string')
  }

  return {
    fromTrusteeId: payload.fromTrusteeId,
    fromTrusteeIndex: Number(payload.fromTrusteeIndex),
    encryptedShareHex: payload.encryptedShareHex,
  }
}

function parseCeremonyCompletePayload(payload: Record<string, unknown>): CeremonyCompletePayload {
  if (payload.status !== 'success') {
    throw new Error('CEREMONY_COMPLETE payload.status must be "success"')
  }
  if (typeof payload.transcriptHash !== 'string' || !payload.transcriptHash.startsWith('0x')) {
    throw new Error('CEREMONY_COMPLETE payload.transcriptHash must be a 0x-prefixed hex string')
  }

  return {
    status: 'success',
    transcriptHash: payload.transcriptHash,
  }
}

function payloadRecord<T extends object>(value: T): Record<string, unknown> {
  return value as unknown as Record<string, unknown>
}

export class TrusteeNode {
  private readonly config: TrusteeNodeConfig
  private readonly store: LocalStore | null
  private readonly backendArtifactPublisher: BackendArtifactPublisher | null
  private readonly keypair: OperationalKeypair
  private ceremony: DkgCeremony
  private ws: WebSocket | null = null
  private shareAckSent = false
  private transcriptHash: string | null = null
  private settled = false

  private resolveResult: ((result: TrusteeNodeResult) => void) | null = null
  private rejectResult: ((err: Error) => void) | null = null

  constructor(config: TrusteeNodeConfig) {
    this.config = config
    this.store = config.store ?? null
    this.backendArtifactPublisher = config.backendArtifactPublisher ?? null

    const checkpoint = this.loadCheckpoint()
    this.keypair = checkpoint
      ? dkgOps.restoreKeypair(checkpoint.operationalSecretKeyHex, checkpoint.operationalPublicKeyHex)
      : dkgOps.generateKeypair()
    this.shareAckSent = checkpoint?.shareAckSent ?? false
    this.transcriptHash = checkpoint?.transcriptHash ?? null

    const ceremonyConfig: CeremonyConfig = {
      sessionId: config.ceremonyId,
      ceremonyId: config.ceremonyId,
      protocolElectionId: config.protocolElectionId,
      threshold: config.threshold,
      trusteeCount: config.trusteeCount,
      trusteeId: config.trusteeId,
      trusteeIndex: config.trusteeIndex,
    }

    this.ceremony = new DkgCeremony(ceremonyConfig, this.keypair, checkpoint?.ceremony)
  }

  /**
   * Runs the full DKG ceremony: connect, join, exchange messages, finalize.
   * Returns the public and local secret artifacts on success.
   * Rejects on abort or error.
   */
  run(): Promise<TrusteeNodeResult> {
    return new Promise((resolve, reject) => {
      this.resolveResult = resolve
      this.rejectResult = reject

      const options: ClientOptions = {}
      if (this.config.sourceIp) {
        options.localAddress = this.config.sourceIp
      }
      const caCertFile = process.env.TRUSTEE_RELAY_CA_CERT_FILE
      if (caCertFile) {
        options.ca = readFileSync(caCertFile)
      }
      this.ws = new WebSocket(this.config.relayUrl, options)

      this.ws.on('open', () => {
        console.log(`[${this.config.trusteeId}] Connected to relay. Joining session...`)
        this.sendJoin()
      })

      this.ws.on('message', (data) => {
        try {
          const parsed = JSON.parse(data.toString()) as unknown
          const relayError = parseRelayErrorMessage(parsed)
          if (relayError) {
            throw new Error(relayError.error)
          }

          const envelope = parseEnvelope(parsed)
          void this.handleMessage(envelope).catch((error) => {
            console.error(`[${this.config.trusteeId}] Error:`, error)
            this.fail(error instanceof Error ? error : new Error(String(error)))
          })
        } catch (error) {
          console.error(`[${this.config.trusteeId}] Error:`, error)
          this.fail(error instanceof Error ? error : new Error(String(error)))
        }
      })

      this.ws.on('error', (error) => {
        console.error(`[${this.config.trusteeId}] WebSocket error:`, error.message)
        this.fail(error)
      })

      this.ws.on('close', () => {
        console.log(`[${this.config.trusteeId}] Disconnected from relay`)
      })
    })
  }

  // ── Message Handling ──────────────────────────────────────────────────────

  private async handleMessage(envelope: TrusteeRelayEnvelope): Promise<void> {
    if (envelope.sessionId !== this.config.ceremonyId) {
      throw new Error(`unexpected sessionId ${envelope.sessionId}`)
    }

    switch (envelope.kind) {
      case 'SESSION_START':
        this.handleSessionStart(envelope)
        break
      case 'SESSION_ABORT': {
        const reason = isRecord(envelope.payload) && typeof envelope.payload.reason === 'string'
          ? envelope.payload.reason
          : 'unknown'
        console.error(`[${this.config.trusteeId}] Session aborted: ${reason}`)
        this.fail(new Error(`Session aborted: ${reason}`))
        break
      }
      case 'VSS_COMMITMENT':
        this.handleCommitment(envelope)
        break
      case 'ENCRYPTED_SHARE':
        this.handleEncryptedShare(envelope)
        break
      case 'CEREMONY_COMPLETE':
        await this.handleCeremonyComplete(envelope)
        break
      default:
        break
    }
  }

  // ── Join ──────────────────────────────────────────────────────────────────

  private sendJoin(): void {
    this.send(buildClientEnvelope<EnvelopeKind>({
      sessionId: this.config.ceremonyId,
      round: 0,
      senderId: this.config.trusteeId,
      kind: 'JOIN_SESSION',
      payload: {
        trusteeIndex: this.config.trusteeIndex,
        operationalPublicKeyHex: this.keypair.publicKeyHex,
      },
    }))
  }

  // ── Session Start ─────────────────────────────────────────────────────────

  private handleSessionStart(envelope: TrusteeRelayEnvelope): void {
    const payload = parseSessionStartPayload(envelope.payload)
    if (payload.threshold !== this.config.threshold || payload.trusteeCount !== this.config.trusteeCount) {
      throw new Error('relay SESSION_START does not match the local trustee configuration')
    }

    console.log(`[${this.config.trusteeId}] Session started with ${payload.trustees.length} trustees`)

    for (const trustee of payload.trustees) {
      if (trustee.trusteeId === this.config.trusteeId) {
        continue
      }

      this.ceremony.registerPeer({
        trusteeId: trustee.trusteeId,
        trusteeIndex: trustee.trusteeIndex,
        operationalPublicKey: new Uint8Array(Buffer.from(trustee.operationalPublicKey.replace(/^0x/, ''), 'hex')),
        operationalPublicKeyHex: trustee.operationalPublicKey,
      })
    }

    const commitments = this.ceremony.getOwnCommitments() ?? this.ceremony.generateCommitments()
    this.persistCheckpoint()

    console.log(`[${this.config.trusteeId}] Broadcasting commitments (${commitments.commitmentsHex.length} points)`)
    this.send(buildClientEnvelope<EnvelopeKind>({
      sessionId: this.config.ceremonyId,
      round: 1,
      senderId: this.config.trusteeId,
      kind: 'VSS_COMMITMENT',
      payload: payloadRecord(commitments),
    }))

    // The relay does not echo a trustee's own commitment back to its sender.
    // In a 1-of-1 ceremony hasAllCommitments() is already satisfied here,
    // so we must advance to shares without waiting for a VSS_COMMITMENT message.
    if (this.ceremony.hasAllCommitments()) {
      console.log(`[${this.config.trusteeId}] All commitments received. Sending encrypted shares...`)
      this.sendEncryptedShares()
    }
  }

  // ── Commitments ───────────────────────────────────────────────────────────

  private handleCommitment(envelope: TrusteeRelayEnvelope): void {
    const payload = parseCommitmentPayload(envelope.payload)
    console.log(`[${this.config.trusteeId}] Received commitments from [${payload.trusteeId}]`)

    this.ceremony.receiveCommitments(payload)
    this.persistCheckpoint()

    if (this.ceremony.hasAllCommitments()) {
      console.log(`[${this.config.trusteeId}] All commitments received. Sending encrypted shares...`)
      this.sendEncryptedShares()
    }
  }

  // ── Shares ────────────────────────────────────────────────────────────────

  private sendEncryptedShares(): void {
    this.ceremony.computeOwnShare()
    this.persistCheckpoint()

    const peers = this.ceremony.getPeerIds()
    for (const peerId of peers) {
      const sharePayload = this.ceremony.computeEncryptedShareFor(peerId, this.ceremony.getPeerIndex(peerId))

      this.send(buildClientEnvelope<EnvelopeKind>({
        sessionId: this.config.ceremonyId,
        round: 2,
        senderId: this.config.trusteeId,
        recipientId: peerId,
        kind: 'ENCRYPTED_SHARE',
        payload: payloadRecord(sharePayload),
      }))
    }

    console.log(`[${this.config.trusteeId}] Sent ${peers.length} encrypted shares`)

    // In a 1-of-1 ceremony there are no peers to exchange shares with.
    // The relay will not route any ENCRYPTED_SHARE back, so handleEncryptedShare
    // is never called. Check here whether we already have all shares (own share
    // is enough) and immediately send the ACK so the relay can complete.
    this.maybeAcknowledgeShares()
  }

  private maybeAcknowledgeShares(): void {
    if (!this.ceremony.hasAllShares() || this.shareAckSent) {
      return
    }

    console.log(`[${this.config.trusteeId}] All shares received and verified. Sending ACK.`)
    const shareAckPayload: ShareAckPayload = {
      verifiedShareSenders: this.ceremony.getVerifiedShareSenderIds(),
    }

    this.send(buildClientEnvelope<EnvelopeKind>({
      sessionId: this.config.ceremonyId,
      round: 2,
      senderId: this.config.trusteeId,
      kind: 'SHARE_ACK',
      payload: payloadRecord(shareAckPayload),
    }))

    this.shareAckSent = true
    this.persistCheckpoint()
  }

  private handleEncryptedShare(envelope: TrusteeRelayEnvelope): void {
    const payload = parseEncryptedSharePayload(envelope.payload)
    console.log(`[${this.config.trusteeId}] Received encrypted share from [${payload.fromTrusteeId}]`)

    this.ceremony.receiveEncryptedShare(payload)
    this.persistCheckpoint()

    this.maybeAcknowledgeShares()
  }

  // ── Ceremony Complete ─────────────────────────────────────────────────────

  private async handleCeremonyComplete(envelope: TrusteeRelayEnvelope): Promise<void> {
    try {
      const payload = parseCeremonyCompletePayload(envelope.payload)
      this.transcriptHash = payload.transcriptHash

      const result = this.ceremony.finalize()
      console.log(`[${this.config.trusteeId}] Ceremony finalized. Joint PK: ${result.jointPublicKeyHex}`)

      const artifacts = this.buildArtifacts(result)
      const publicArtifactPath = this.store ? this.store.savePublicArtifact(artifacts.publicArtifact) : null
      const localSecretArtifactPath = this.store ? this.store.saveLocalSecret(artifacts.localSecretArtifact) : null

      this.ceremony.destroy()
      this.ws?.close()

      let backendImport: BackendArtifactImportResult | null = null
      if (this.backendArtifactPublisher) {
        backendImport = await this.backendArtifactPublisher.publish(this.config.trusteeId, artifacts.publicArtifact)

        if (backendImport.status === 'imported') {
          console.log(`[${this.config.trusteeId}] Public artifact imported into backend`)
        } else {
          console.log(`[${this.config.trusteeId}] Backend import skipped: ${backendImport.skippedReason}`)
        }
      }

      // Only delete checkpoint after backend import completes (or is not configured)
      if (this.store) {
        this.store.deleteTrusteeCheckpoint(this.config.ceremonyId, this.config.trusteeId)
      }

      this.succeed({
        ...artifacts,
        publicArtifactPath,
        localSecretArtifactPath,
        backendImport,
      })
    } catch (error) {
      this.fail(error instanceof Error ? error : new Error(String(error)))
    }
  }

  /**
   * Retry a pending backend import if the trustee crashed after ceremony completion
   * but before successfully importing the artifact to the backend.
   *
   * Returns the import result, or null if there was nothing to retry.
   */
  static async retryPendingBackendImport(
    config: Pick<TrusteeNodeConfig, 'ceremonyId' | 'trusteeId'>,
    store: LocalStore,
    publisher: BackendArtifactPublisher,
  ): Promise<BackendArtifactImportResult | null> {
    const publicArtifact = store.loadPublicArtifact(config.ceremonyId)
    if (!publicArtifact) {
      return null
    }

    // If checkpoint still exists, ceremony completed but import didn't finish
    const checkpoint = store.loadTrusteeCheckpoint(config.ceremonyId, config.trusteeId)
    if (!checkpoint) {
      return null // checkpoint deleted = import already succeeded
    }

    console.log(`[${config.trusteeId}] Found pending backend import. Retrying...`)
    const result = await publisher.publish(config.trusteeId, publicArtifact)

    if (result.status === 'imported') {
      store.deleteTrusteeCheckpoint(config.ceremonyId, config.trusteeId)
      console.log(`[${config.trusteeId}] Pending backend import succeeded`)
    }

    return result
  }

  // ── Artifact Building ─────────────────────────────────────────────────────

  private buildArtifacts(result: CeremonyResult): Pick<TrusteeNodeResult, 'publicArtifact' | 'localSecretArtifact'> {
    const trusteesInfo = [
      {
        trusteeId: this.config.trusteeId,
        trusteeIndex: this.config.trusteeIndex,
        operationalPublicKey: this.keypair.publicKeyHex,
      },
      ...result.trustees.map((trustee) => ({
        trusteeId: trustee.trusteeId,
        trusteeIndex: trustee.trusteeIndex,
        operationalPublicKey: trustee.operationalPublicKeyHex,
      })),
    ].sort((left, right) => left.trusteeIndex - right.trusteeIndex)

    const commitments = [...result.allCommitments.values()]
      .sort((left, right) => left.trusteeIndex - right.trusteeIndex)
      .map((commitment) => ({
        trusteeId: commitment.trusteeId,
        trusteeIndex: commitment.trusteeIndex,
        values: commitment.commitmentsHex,
      }))

    const publicArtifact = buildTrusteePublicArtifact({
      protocolElectionId: this.config.protocolElectionId,
      ceremonyId: this.config.ceremonyId,
      threshold: this.config.threshold,
      trusteeCount: this.config.trusteeCount,
      trustees: trusteesInfo,
      commitments,
      tallyPublicKey: result.jointPublicKeyHex,
      transcriptHash: this.transcriptHash,
    })

    const localSecretArtifact = buildTrusteeLocalSecretArtifact({
      ceremonyId: this.config.ceremonyId,
      protocolElectionId: this.config.protocolElectionId,
      trusteeId: this.config.trusteeId,
      trusteeIndex: this.config.trusteeIndex,
      localSecretShare: bytesToHex(result.localSecretShare),
      operationalPublicKey: this.keypair.publicKeyHex,
    })

    return { publicArtifact, localSecretArtifact }
  }

  // ── Persistence ───────────────────────────────────────────────────────────

  private loadCheckpoint(): TrusteeRuntimeCheckpoint | null {
    if (!this.store) {
      return null
    }

    const checkpoint = this.store.loadTrusteeCheckpoint(this.config.ceremonyId, this.config.trusteeId)
    if (!checkpoint) {
      return null
    }

    this.assertCheckpointMatchesConfig(checkpoint)
    console.log(`[${this.config.trusteeId}] Restored persisted trustee checkpoint`)
    return checkpoint
  }

  private assertCheckpointMatchesConfig(checkpoint: TrusteeRuntimeCheckpoint): void {
    if (
      checkpoint.ceremonyId !== this.config.ceremonyId
      || checkpoint.protocolElectionId !== this.config.protocolElectionId
      || checkpoint.trusteeId !== this.config.trusteeId
      || checkpoint.trusteeIndex !== this.config.trusteeIndex
      || checkpoint.threshold !== this.config.threshold
      || checkpoint.trusteeCount !== this.config.trusteeCount
    ) {
      throw new Error(`persisted checkpoint for trustee ${this.config.trusteeId} does not match the current configuration`)
    }
  }

  private persistCheckpoint(): void {
    if (!this.store || this.settled) {
      return
    }

    const checkpoint: TrusteeRuntimeCheckpoint = {
      ceremonyId: this.config.ceremonyId,
      protocolElectionId: this.config.protocolElectionId,
      trusteeId: this.config.trusteeId,
      trusteeIndex: this.config.trusteeIndex,
      threshold: this.config.threshold,
      trusteeCount: this.config.trusteeCount,
      operationalSecretKeyHex: bytesToHex(this.keypair.secretKey),
      operationalPublicKeyHex: this.keypair.publicKeyHex,
      shareAckSent: this.shareAckSent,
      transcriptHash: this.transcriptHash,
      ceremony: this.ceremony.snapshot(),
      updatedAt: new Date().toISOString(),
    }

    this.store.saveTrusteeCheckpoint(checkpoint)
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  private send(envelope: TrusteeRelayEnvelope): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(envelope))
    }
  }

  private fail(error: Error): void {
    if (this.settled) {
      return
    }

    this.settled = true
    this.rejectResult?.(error)
  }

  private succeed(result: TrusteeNodeResult): void {
    if (this.settled) {
      return
    }

    this.settled = true
    this.resolveResult?.(result)
  }
}

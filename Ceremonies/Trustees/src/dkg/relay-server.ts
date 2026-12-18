/**
 * Isego Relay Server — central message router for DKG ceremonies.
 *
 * - Authenticates trustees by the source IP declared for each trustee slot.
 * - Binds each joined trustee identity to a single socket.
 * - Routes broadcast and directed messages.
 * - Persists relay state and the encrypted public transcript for auditability.
 */
import type { IncomingMessage, Server as HttpServer } from 'node:http'
import { createServer as createHttpsServer } from 'node:https'
import { readFileSync } from 'node:fs'
import { WebSocketServer, WebSocket } from 'ws'
import {
  buildCeremonyTranscript,
  ENVELOPE_KINDS,
} from '../../../../Shared/crypto/dkg-contracts.js'
import type {
  CeremonyTrusteeDefinition,
  EnvelopeKind,
  TrusteeCeremonyTranscript,
  TrusteeRelayEnvelope,
  TrusteeCeremonyConfig,
} from '../../../../Shared/crypto/dkg-contracts.js'
import { sha256Hex, stableStringify } from '../../../../Shared/crypto/canonical-json.js'
import { hexToBytes } from '../../../../Shared/crypto/dkg-contracts.js'
import {
  buildServerEnvelope,
  isRecord,
  parseRelayEnvelope,
  RelayEnvelopeError,
} from '../../../../Shared/transport/relay-envelope.js'
import { computeJointPublicKeyHex } from './operations.js'
import { CeremonyRound } from '../shared/types.js'
import type {
  CeremonyCompletePayload,
  CommitmentPayload,
  EncryptedSharePayload,
  JoinSessionPayload,
  RelaySessionSnapshot,
  RelaySessionState,
  SessionStartPayload,
  ShareAckPayload,
  TrusteeRegistration,
  TrusteeSessionState,
  TranscriptEntry,
} from '../shared/types.js'
import type { LocalStore } from '../storage/local-store.js'

interface RelayErrorMessage {
  error: string
}

const DEFAULT_RECONNECT_GRACE_MS = 30_000

export interface RelayServerConfig {
  port: number
  ceremony: TrusteeCeremonyConfig
  store?: LocalStore
  reconnectGraceMs?: number
  tls?: {
    certFile: string
    keyFile: string
  }
}

function normalizeIpAddress(ipAddress: string): string {
  if (ipAddress === '::1') {
    return '127.0.0.1'
  }

  return ipAddress.startsWith('::ffff:') ? ipAddress.slice(7) : ipAddress
}

function sameMembers(left: string[], right: string[]): boolean {
  if (left.length !== right.length) {
    return false
  }

  return left.every((value, index) => value === right[index])
}

function parseJoinPayload(payload: Record<string, unknown>): JoinSessionPayload {
  if (!Number.isInteger(payload.trusteeIndex) || Number(payload.trusteeIndex) < 1) {
    throw new Error('JOIN_SESSION payload.trusteeIndex must be a positive integer')
  }
  if (typeof payload.operationalPublicKeyHex !== 'string' || !payload.operationalPublicKeyHex.startsWith('0x')) {
    throw new Error('JOIN_SESSION payload.operationalPublicKeyHex must be a 0x-prefixed hex string')
  }

  return {
    trusteeIndex: Number(payload.trusteeIndex),
    operationalPublicKeyHex: payload.operationalPublicKeyHex,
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

function parseShareAckPayload(payload: Record<string, unknown>): ShareAckPayload {
  if (!Array.isArray(payload.verifiedShareSenders)) {
    throw new Error('SHARE_ACK payload.verifiedShareSenders must be an array')
  }

  const verifiedShareSenders = payload.verifiedShareSenders.map((value, index) => {
    if (typeof value !== 'string' || value.trim().length === 0) {
      throw new Error(`SHARE_ACK payload.verifiedShareSenders[${index}] must be a non-empty string`)
    }

    return value.trim()
  })

  const unique = Array.from(new Set(verifiedShareSenders)).sort()
  if (unique.length !== verifiedShareSenders.length) {
    throw new Error('SHARE_ACK payload.verifiedShareSenders contains duplicates')
  }

  return { verifiedShareSenders: unique }
}

export class RelayServer {
  private readonly config: RelayServerConfig
  private readonly store: LocalStore | null
  private wss: WebSocketServer | null = null
  private httpServer: HttpServer | null = null
  private readonly connections = new Map<string, WebSocket>()
  private readonly socketBindings = new WeakMap<WebSocket, string>()
  private readonly session: RelaySessionState
  private readonly seenMessageIds = new Set<string>()
  private readonly transcriptMessages: TrusteeRelayEnvelope[] = []
  private readonly reconnectGraceMs: number
  private readonly reconnectTimers = new Map<string, ReturnType<typeof setTimeout>>()
  private onComplete: ((session: RelaySessionState) => void) | null = null
  private stopping = false

  constructor(config: RelayServerConfig) {
    this.config = config
    this.store = config.store ?? null
    this.reconnectGraceMs = config.reconnectGraceMs ?? DEFAULT_RECONNECT_GRACE_MS
    this.session = {
      sessionId: config.ceremony.ceremonyId,
      ceremonyId: config.ceremony.ceremonyId,
      protocolElectionId: config.ceremony.protocolElectionId,
      threshold: config.ceremony.threshold,
      trusteeCount: config.ceremony.trusteeCount,
      trusteeDefinitions: config.ceremony.trustees,
      currentRound: CeremonyRound.WAITING,
      trustees: new Map(config.ceremony.trustees.map((trustee) => [
        trustee.trusteeId,
        {
          expected: trustee,
          registration: null,
          remoteIp: null,
          connected: false,
          commitmentsReceived: false,
          sharesReceived: new Set<string>(),
          shareAcksReceived: new Set<string>(),
        } satisfies TrusteeSessionState,
      ])),
      commitmentMessages: new Map(),
      transcript: [],
      transcriptHash: null,
      completedAt: null,
    }
  }

  get sessionState(): Readonly<RelaySessionState> { return this.session }

  start(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.stopping = false
      let started = false
      const onListening = () => {
        started = true
        const scheme = this.config.tls ? 'wss' : 'ws'
        console.log(`[Relay] DKG relay server listening on ${scheme}://0.0.0.0:${this.config.port}`)
        console.log(`[Relay] Session ${this.session.sessionId}: waiting for ${this.session.trusteeCount} trustees`)
        this.persistSessionSnapshot()
        resolve()
      }

      if (this.config.tls) {
        this.httpServer = createHttpsServer({
          cert: readFileSync(this.config.tls.certFile),
          key: readFileSync(this.config.tls.keyFile),
        })
        this.wss = new WebSocketServer({ server: this.httpServer })
        this.httpServer.listen(this.config.port, onListening)
        this.httpServer.once('error', (error) => {
          if (!started) {
            this.wss = null
            this.httpServer = null
            reject(error)
          }
        })
      } else {
        this.wss = new WebSocketServer({ port: this.config.port }, onListening)
      }

      this.wss.once('error', (error) => {
        if (!started) {
          this.wss = null
          reject(error)
        }
      })
      this.wss.on('connection', (ws, request) => this.handleConnection(ws, request))
    })
  }

  onCeremonyComplete(cb: (session: RelaySessionState) => void): void {
    this.onComplete = cb
  }

  async stop(): Promise<void> {
    this.stopping = true

    for (const timer of this.reconnectTimers.values()) {
      clearTimeout(timer)
    }
    this.reconnectTimers.clear()

    this.persistSessionSnapshot()

    const sockets = this.wss ? Array.from(this.wss.clients) : [...this.connections.values()]
    for (const ws of sockets) {
      ws.close()
    }
    this.connections.clear()

    if (this.wss) {
      await new Promise<void>((resolve) => this.wss!.close(() => resolve()))
      this.wss = null
    }
    if (this.httpServer) {
      await new Promise<void>((resolve) => this.httpServer!.close(() => resolve()))
      this.httpServer = null
    }
  }

  // ── Connection Handling ──────────────────────────────────────────────────

  private handleConnection(ws: WebSocket, request: IncomingMessage): void {
    const remoteIp = normalizeIpAddress(request.socket.remoteAddress ?? '')
    let trusteeId: string | null = null

    ws.on('message', (data) => {
      try {
        const envelope = this.parseEnvelope(data.toString())

        if (envelope.kind === 'JOIN_SESSION') {
          this.ensureFreshMessageId(envelope.messageId)
          trusteeId = this.handleJoin(ws, remoteIp, envelope)
        } else {
          this.assertSocketBinding(ws, envelope.senderId)
          this.ensureFreshMessageId(envelope.messageId)
          this.handleProtocolMessage(envelope)
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        console.error(`[Relay] Error: ${message}`)
        this.sendError(ws, message)
      }
    })

    ws.on('close', () => {
      if (!trusteeId) {
        return
      }

      const disconnectedId = trusteeId
      const trusteeState = this.session.trustees.get(disconnectedId)
      if (!trusteeState) {
        return
      }

      console.log(`[Relay] Trustee [${disconnectedId}] disconnected`)
      trusteeState.connected = false
      this.connections.delete(disconnectedId)
      this.socketBindings.delete(ws)
      this.persistSessionSnapshot()

      const isCeremonyInProgress =
        !this.stopping
        && this.session.currentRound > CeremonyRound.WAITING
        && this.session.currentRound < CeremonyRound.COMPLETE
        && this.session.currentRound !== CeremonyRound.ABORTED

      if (isCeremonyInProgress) {
        console.log(`[Relay] Waiting ${this.reconnectGraceMs}ms for [${disconnectedId}] to reconnect...`)
        const timer = setTimeout(() => {
          this.reconnectTimers.delete(disconnectedId)
          const currentState = this.session.trustees.get(disconnectedId)
          if (currentState && !currentState.connected) {
            this.abortSession(`Trustee ${disconnectedId} did not reconnect within ${this.reconnectGraceMs}ms`)
          }
        }, this.reconnectGraceMs)
        this.reconnectTimers.set(disconnectedId, timer)
      }
    })
  }

  // ── Join ──────────────────────────────────────────────────────────────────

  private handleJoin(ws: WebSocket, remoteIp: string, envelope: TrusteeRelayEnvelope): string {
    if (!isRecord(envelope.payload)) {
      throw new Error('JOIN_SESSION payload must be an object')
    }

    const payload = parseJoinPayload(envelope.payload)
    const trusteeState = this.session.trustees.get(envelope.senderId)
    if (!trusteeState) {
      throw new Error(`unauthorized trustee: ${envelope.senderId}`)
    }

    const allowedIps = trusteeState.expected.allowedIps.map(normalizeIpAddress)
    if (allowedIps.length > 0 && !allowedIps.includes(remoteIp)) {
      throw new Error(`unauthorized IP ${remoteIp} for trustee ${envelope.senderId}`)
    }
    if (payload.trusteeIndex !== trusteeState.expected.trusteeIndex) {
      throw new Error(`trusteeIndex mismatch for ${envelope.senderId}`)
    }
    if (this.connections.has(envelope.senderId)) {
      throw new Error(`trustee already connected: ${envelope.senderId}`)
    }

    // Handle reconnection during active ceremony
    const isReconnection = this.session.currentRound > CeremonyRound.WAITING
    if (isReconnection) {
      if (
        this.session.currentRound >= CeremonyRound.COMPLETE
        || this.session.currentRound === CeremonyRound.ABORTED
      ) {
        throw new Error('session already ended')
      }

      // Cancel abort timer
      const timer = this.reconnectTimers.get(envelope.senderId)
      if (timer) {
        clearTimeout(timer)
        this.reconnectTimers.delete(envelope.senderId)
        console.log(`[Relay] Trustee [${envelope.senderId}] reconnected within grace window`)
      }
    } else if (this.session.currentRound !== CeremonyRound.WAITING) {
      throw new Error('session already started')
    }

    if (!isReconnection) {
      const registration: TrusteeRegistration = {
        trusteeId: envelope.senderId,
        trusteeIndex: payload.trusteeIndex,
        operationalPublicKey: new Uint8Array(hexToBytes(payload.operationalPublicKeyHex)),
        operationalPublicKeyHex: payload.operationalPublicKeyHex,
      }

      trusteeState.registration = registration
    }

    trusteeState.remoteIp = remoteIp
    trusteeState.connected = true

    this.connections.set(envelope.senderId, ws)
    this.socketBindings.set(ws, envelope.senderId)

    this.logTranscript(envelope)
    this.persistSessionSnapshot()
    console.log(`[Relay] Trustee [${envelope.senderId}] ${isReconnection ? 'reconnected' : 'joined'} from ${remoteIp} (${this.connections.size}/${this.session.trusteeCount})`)

    if (!isReconnection && this.connections.size === this.session.trusteeCount) {
      this.startSession()
    }

    return envelope.senderId
  }

  // ── Session Start ─────────────────────────────────────────────────────────

  private startSession(): void {
    this.session.currentRound = CeremonyRound.COMMITMENTS
    console.log('[Relay] All trustees connected. Starting ceremony.')

    const trustees = this.getRegisteredTrustees()
      .map((registration) => ({
        trusteeId: registration.trusteeId,
        trusteeIndex: registration.trusteeIndex,
        operationalPublicKey: registration.operationalPublicKeyHex,
      }))

    const envelope = this.createRelayEnvelope<SessionStartPayload>('SESSION_START', 0, {
      threshold: this.session.threshold,
      trusteeCount: this.session.trusteeCount,
      trustees,
    })

    this.logTranscript(envelope)
    this.broadcast(envelope)
    this.persistSessionSnapshot()
  }

  // ── Protocol Messages ─────────────────────────────────────────────────────

  private handleProtocolMessage(envelope: TrusteeRelayEnvelope): void {
    this.logTranscript(envelope)

    switch (envelope.kind) {
      case 'VSS_COMMITMENT':
        this.handleCommitment(envelope)
        break
      case 'ENCRYPTED_SHARE':
        this.handleEncryptedShare(envelope)
        break
      case 'SHARE_ACK':
        this.handleShareAck(envelope)
        break
      case 'CEREMONY_COMPLETE':
        throw new Error('trustees cannot emit CEREMONY_COMPLETE; only the relay can close the ceremony')
      default:
        throw new Error(`unexpected message kind: ${envelope.kind}`)
    }
  }

  private handleCommitment(envelope: TrusteeRelayEnvelope): void {
    if (this.session.currentRound !== CeremonyRound.COMMITMENTS || envelope.round !== 1) {
      throw new Error(`commitments not expected in round ${this.session.currentRound}`)
    }
    if (!isRecord(envelope.payload)) {
      throw new Error('VSS_COMMITMENT payload must be an object')
    }

    const payload = parseCommitmentPayload(envelope.payload)
    const trusteeState = this.mustGetTrusteeState(envelope.senderId)
    const registration = trusteeState.registration
    if (!registration) {
      throw new Error(`trustee ${envelope.senderId} has not completed JOIN_SESSION`)
    }
    if (payload.trusteeId !== envelope.senderId || payload.trusteeIndex !== registration.trusteeIndex) {
      throw new Error(`invalid commitment identity for ${envelope.senderId}`)
    }
    if (trusteeState.commitmentsReceived) {
      throw new Error(`duplicate commitments from ${envelope.senderId}`)
    }

    trusteeState.commitmentsReceived = true
    this.session.commitmentMessages.set(envelope.senderId, payload)

    console.log(`[Relay] Commitments from [${envelope.senderId}] (${this.session.commitmentMessages.size}/${this.session.trusteeCount})`)
    this.broadcast(envelope, envelope.senderId)

    if (this.session.commitmentMessages.size === this.session.trusteeCount) {
      this.session.currentRound = CeremonyRound.SHARES
      console.log('[Relay] All commitments received. Advancing to shares round.')
    }

    this.persistSessionSnapshot()
  }

  private handleEncryptedShare(envelope: TrusteeRelayEnvelope): void {
    if (this.session.currentRound !== CeremonyRound.SHARES || envelope.round !== 2) {
      throw new Error(`shares not expected in round ${this.session.currentRound}`)
    }
    if (!envelope.recipientId) {
      throw new Error('encrypted share must have a recipientId')
    }
    if (!isRecord(envelope.payload)) {
      throw new Error('ENCRYPTED_SHARE payload must be an object')
    }

    const payload = parseEncryptedSharePayload(envelope.payload)
    const senderState = this.mustGetTrusteeState(envelope.senderId)
    const senderRegistration = senderState.registration
    if (!senderRegistration) {
      throw new Error(`trustee ${envelope.senderId} has not completed JOIN_SESSION`)
    }
    if (payload.fromTrusteeId !== envelope.senderId || payload.fromTrusteeIndex !== senderRegistration.trusteeIndex) {
      throw new Error(`invalid encrypted share identity for ${envelope.senderId}`)
    }
    if (envelope.recipientId === envelope.senderId) {
      throw new Error('trustee cannot send an encrypted share to itself via relay')
    }

    const recipientState = this.mustGetTrusteeState(envelope.recipientId)
    const recipientWs = this.connections.get(envelope.recipientId)
    if (!recipientState.connected || !recipientWs || recipientWs.readyState !== WebSocket.OPEN) {
      this.abortSession(`Recipient ${envelope.recipientId} is not connected for encrypted share delivery`)
      return
    }
    if (recipientState.sharesReceived.has(envelope.senderId)) {
      throw new Error(`duplicate encrypted share ${envelope.senderId} -> ${envelope.recipientId}`)
    }

    recipientWs.send(JSON.stringify(envelope))
    recipientState.sharesReceived.add(envelope.senderId)
    this.persistSessionSnapshot()
  }

  private handleShareAck(envelope: TrusteeRelayEnvelope): void {
    if (this.session.currentRound !== CeremonyRound.SHARES || envelope.round !== 2) {
      throw new Error(`share acknowledgements not expected in round ${this.session.currentRound}`)
    }
    if (!isRecord(envelope.payload)) {
      throw new Error('SHARE_ACK payload must be an object')
    }

    const payload = parseShareAckPayload(envelope.payload)
    const senderState = this.mustGetTrusteeState(envelope.senderId)
    if (senderState.shareAcksReceived.size > 0) {
      throw new Error(`duplicate SHARE_ACK from ${envelope.senderId}`)
    }

    const expectedShareSenders = this.getExpectedPeerIds(envelope.senderId)
    const routedShareSenders = Array.from(senderState.sharesReceived).sort()
    if (!sameMembers(routedShareSenders, expectedShareSenders)) {
      throw new Error(`cannot accept SHARE_ACK from ${envelope.senderId} before all shares are routed`)
    }
    if (!sameMembers(payload.verifiedShareSenders, expectedShareSenders)) {
      throw new Error(`SHARE_ACK from ${envelope.senderId} does not cover the expected share senders`)
    }

    senderState.shareAcksReceived = new Set(payload.verifiedShareSenders)
    console.log(`[Relay] Share ACK from [${envelope.senderId}] for ${payload.verifiedShareSenders.length} verified shares`)

    if (this.allTrusteesAcknowledgedShares()) {
      this.completeCeremony()
    }

    this.persistSessionSnapshot()
  }

  // ── Validation ────────────────────────────────────────────────────────────

  private parseEnvelope(payload: string): TrusteeRelayEnvelope {
    let envelope: TrusteeRelayEnvelope
    try {
      envelope = parseRelayEnvelope<EnvelopeKind>(payload) as TrusteeRelayEnvelope
    } catch (error) {
      if (error instanceof RelayEnvelopeError) {
        throw new Error(error.message)
      }
      throw error
    }
    if (envelope.sessionId !== this.session.sessionId) {
      throw new Error(`invalid sessionId: ${envelope.sessionId}`)
    }
    if (!ENVELOPE_KINDS.includes(envelope.kind)) {
      throw new Error(`unknown message kind: ${envelope.kind}`)
    }
    return envelope
  }

  private ensureFreshMessageId(messageId: string): void {
    if (this.seenMessageIds.has(messageId)) {
      throw new Error(`duplicate messageId: ${messageId}`)
    }

    this.seenMessageIds.add(messageId)
  }

  private assertSocketBinding(ws: WebSocket, senderId: string): void {
    const boundTrusteeId = this.socketBindings.get(ws)
    if (!boundTrusteeId) {
      throw new Error('socket has not completed JOIN_SESSION')
    }
    if (boundTrusteeId !== senderId) {
      throw new Error(`socket is bound to ${boundTrusteeId}, not ${senderId}`)
    }
  }

  // ── Broadcast ─────────────────────────────────────────────────────────────

  private broadcast(envelope: TrusteeRelayEnvelope, excludeId?: string): void {
    const message = JSON.stringify(envelope)
    for (const [trusteeId, ws] of this.connections.entries()) {
      if (trusteeId !== excludeId && ws.readyState === WebSocket.OPEN) {
        ws.send(message)
      }
    }
  }

  // ── Completion ────────────────────────────────────────────────────────────

  private completeCeremony(): void {
    if (this.session.currentRound === CeremonyRound.COMPLETE) {
      return
    }

    const transcript = this.buildTranscriptArtifact()
    this.session.currentRound = CeremonyRound.COMPLETE
    this.session.transcriptHash = transcript.transcriptHash
    this.session.completedAt = transcript.completedAt

    console.log('[Relay] All shares acknowledged. Ceremony complete.')

    const envelope = this.createRelayEnvelope<CeremonyCompletePayload>('CEREMONY_COMPLETE', 3, {
      status: 'success',
      transcriptHash: transcript.transcriptHash,
    })

    this.logTranscript(envelope)
    this.broadcast(envelope)
    this.persistTranscript(transcript)
    this.persistSessionSnapshot()
    this.onComplete?.(this.session)
  }

  // ── Abort ─────────────────────────────────────────────────────────────────

  private abortSession(reason: string): void {
    if (this.session.currentRound === CeremonyRound.ABORTED || this.session.currentRound === CeremonyRound.COMPLETE) {
      return
    }

    console.error(`[Relay] ABORTING: ${reason}`)
    this.session.currentRound = CeremonyRound.ABORTED

    const envelope = this.createRelayEnvelope('SESSION_ABORT', -1, { reason })
    this.logTranscript(envelope)
    this.broadcast(envelope)
    this.persistTranscript(this.buildTranscriptArtifact())
    this.persistSessionSnapshot()
  }

  // ── Transcript ────────────────────────────────────────────────────────────

  private logTranscript(envelope: TrusteeRelayEnvelope): void {
    this.transcriptMessages.push(envelope)
    this.session.transcript.push(this.toTranscriptEntry(envelope))
  }

  private toTranscriptEntry(envelope: TrusteeRelayEnvelope): TranscriptEntry {
    return {
      round: envelope.round,
      kind: envelope.kind,
      senderId: envelope.senderId,
      recipientId: envelope.recipientId,
      timestamp: envelope.timestamp,
      payloadHash: sha256Hex(stableStringify(envelope.payload)),
    }
  }

  private buildTranscriptArtifact(): TrusteeCeremonyTranscript {
    const rounds = new Map<number, TrusteeRelayEnvelope[]>()
    for (const envelope of this.transcriptMessages) {
      const messages = rounds.get(envelope.round) ?? []
      messages.push(envelope)
      rounds.set(envelope.round, messages)
    }

    return buildCeremonyTranscript({
      ceremonyId: this.session.ceremonyId,
      protocolElectionId: this.session.protocolElectionId,
      config: this.config.ceremony,
      rounds: [...rounds.entries()]
        .sort(([leftRound], [rightRound]) => leftRound - rightRound)
        .map(([round, messages]) => ({ round, messages })),
      result: this.buildTranscriptResult(),
    })
  }

  private buildTranscriptResult(): { tallyPublicKey: string; trustees: SessionStartPayload['trustees'] } | null {
    if (this.session.commitmentMessages.size !== this.session.trusteeCount) {
      return null
    }

    const orderedCommitments = [...this.session.commitmentMessages.values()]
      .sort((left, right) => left.trusteeIndex - right.trusteeIndex)
    const flatCommitments = new Uint8Array(orderedCommitments.length * 64)

    orderedCommitments.forEach((commitment, index) => {
      flatCommitments.set(new Uint8Array(hexToBytes(commitment.commitmentsHex[0])), index * 64)
    })

    return {
      tallyPublicKey: computeJointPublicKeyHex(flatCommitments),
      trustees: this.getRegisteredTrustees().map((registration) => ({
        trusteeId: registration.trusteeId,
        trusteeIndex: registration.trusteeIndex,
        operationalPublicKey: registration.operationalPublicKeyHex,
      })),
    }
  }

  // ── Persistence ───────────────────────────────────────────────────────────

  private persistSessionSnapshot(): void {
    if (!this.store) {
      return
    }

    const snapshot: RelaySessionSnapshot = {
      sessionId: this.session.sessionId,
      ceremonyId: this.session.ceremonyId,
      protocolElectionId: this.session.protocolElectionId,
      threshold: this.session.threshold,
      trusteeCount: this.session.trusteeCount,
      currentRound: this.session.currentRound,
      transcriptHash: this.session.transcriptHash,
      completedAt: this.session.completedAt,
      trustees: [...this.session.trustees.values()]
        .map((state) => ({
          trusteeId: state.expected.trusteeId,
          trusteeIndex: state.expected.trusteeIndex,
          allowedIps: state.expected.allowedIps,
          connected: state.connected,
          remoteIp: state.remoteIp,
          operationalPublicKeyHex: state.registration?.operationalPublicKeyHex ?? null,
          commitmentsReceived: state.commitmentsReceived,
          sharesReceived: Array.from(state.sharesReceived).sort(),
          shareAcksReceived: Array.from(state.shareAcksReceived).sort(),
        }))
        .sort((left, right) => left.trusteeIndex - right.trusteeIndex),
      transcriptEntries: [...this.session.transcript],
      updatedAt: new Date().toISOString(),
    }

    this.store.saveRelaySessionSnapshot(snapshot)
  }

  private persistTranscript(transcript: TrusteeCeremonyTranscript): void {
    if (!this.store) {
      return
    }

    this.store.saveTranscript(transcript)
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  private createRelayEnvelope<T extends object>(
    kind: TrusteeRelayEnvelope['kind'],
    round: number,
    payload: T,
  ): TrusteeRelayEnvelope {
    return buildServerEnvelope<EnvelopeKind>({
      sessionId: this.session.sessionId,
      round,
      kind,
      payload: payload as unknown as Record<string, unknown>,
      senderId: 'relay',
    }) as TrusteeRelayEnvelope
  }

  private getRegisteredTrustees(): TrusteeRegistration[] {
    return [...this.session.trustees.values()]
      .map((state) => state.registration)
      .filter((registration): registration is TrusteeRegistration => registration !== null)
      .sort((left, right) => left.trusteeIndex - right.trusteeIndex)
  }

  private getExpectedPeerIds(trusteeId: string): string[] {
    return this.session.trusteeDefinitions
      .filter((trustee) => trustee.trusteeId !== trusteeId)
      .map((trustee) => trustee.trusteeId)
      .sort()
  }

  private allTrusteesAcknowledgedShares(): boolean {
    return [...this.session.trustees.entries()].every(([trusteeId, state]) => (
      state.shareAcksReceived.size === this.getExpectedPeerIds(trusteeId).length
    ))
  }

  private mustGetTrusteeState(trusteeId: string): TrusteeSessionState {
    const trusteeState = this.session.trustees.get(trusteeId)
    if (!trusteeState) {
      throw new Error(`unknown trustee: ${trusteeId}`)
    }

    return trusteeState
  }

  private sendError(ws: WebSocket, message: string): void {
    const payload: RelayErrorMessage = { error: message }
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload))
    }
  }
}

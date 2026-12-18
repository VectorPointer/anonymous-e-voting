/**
 * DKG Ceremony — trustee-side orchestration.
 *
 * Manages the local state machine for a single trustee participating
 * in a Feldman VSS DKG ceremony via the relay.
 */
import type { TrusteeInfo } from '../../../../Shared/crypto/dkg-contracts.js'
import { bytesToHex, hexToBytes } from '../../../../Shared/crypto/dkg-contracts.js'
import * as dkgOps from './operations.js'
import type { OperationalKeypair, PolynomialOutput } from './operations.js'
import { CeremonyRound } from '../shared/types.js'
import type {
  CeremonyStateSnapshot,
  CommitmentPayload,
  EncryptedSharePayload,
  TrusteeRegistration,
} from '../shared/types.js'

const POINT_BYTES = 64

export interface CeremonyConfig {
  sessionId: string
  ceremonyId: string
  protocolElectionId: string
  threshold: number
  trusteeCount: number
  trusteeId: string
  trusteeIndex: number
}

export interface CeremonyResult {
  localSecretShare: Uint8Array
  jointPublicKey: Uint8Array
  jointPublicKeyHex: string
  allCommitments: Map<string, CommitmentPayload>
  trustees: TrusteeRegistration[]
}

export class DkgCeremony {
  private readonly config: CeremonyConfig
  private readonly keypair: OperationalKeypair
  private polynomial: PolynomialOutput | null = null
  private round: CeremonyRound = CeremonyRound.WAITING

  // Received data from other trustees
  private readonly receivedCommitments = new Map<string, CommitmentPayload>()
  private readonly receivedShares = new Map<string, Uint8Array>()
  private readonly peerPublicKeys = new Map<string, Uint8Array>()
  private readonly peerRegistrations = new Map<string, TrusteeRegistration>()

  constructor(config: CeremonyConfig, keypair: OperationalKeypair, snapshot?: CeremonyStateSnapshot) {
    this.config = config
    this.keypair = keypair

    if (snapshot) {
      this.restoreSnapshot(snapshot)
    }
  }

  get currentRound(): CeremonyRound { return this.round }
  get operationalPublicKeyHex(): string { return this.keypair.publicKeyHex }

  getOwnCommitments(): CommitmentPayload | null {
    return this.receivedCommitments.get(this.config.trusteeId) ?? null
  }

  getPeerIds(): string[] {
    return this.getSortedPeerRegistrations().map((registration) => registration.trusteeId)
  }

  getPeerIndex(peerId: string): number {
    const registration = this.peerRegistrations.get(peerId)
    if (!registration) {
      throw new Error(`unknown peer: ${peerId}`)
    }

    return registration.trusteeIndex
  }

  getVerifiedShareSenderIds(): string[] {
    return [...this.receivedShares.keys()]
      .filter((trusteeId) => trusteeId !== this.config.trusteeId)
      .sort((left, right) => this.getPeerIndex(left) - this.getPeerIndex(right))
  }

  snapshot(): CeremonyStateSnapshot {
    return {
      round: this.round,
      polynomialCoefficientsHex: this.polynomial ? bytesToHex(this.polynomial.coefficients) : null,
      ownCommitments: this.getOwnCommitments(),
      peerRegistrations: this.getSortedPeerRegistrations().map((registration) => ({
        trusteeId: registration.trusteeId,
        trusteeIndex: registration.trusteeIndex,
        operationalPublicKey: registration.operationalPublicKeyHex,
      })),
      receivedCommitments: this.getSortedCommitments(),
      receivedShares: this.getSortedReceivedShares(),
    }
  }

  // ── Round 0: Session Start ───────────────────────────────────────────────

  registerPeer(reg: TrusteeRegistration): void {
    this.peerPublicKeys.set(reg.trusteeId, reg.operationalPublicKey)
    this.peerRegistrations.set(reg.trusteeId, reg)
  }

  // ── Round 1: Generate & Broadcast Commitments ────────────────────────────

  generateCommitments(): CommitmentPayload {
    if (this.polynomial) {
      const existingCommitments = this.getOwnCommitments()
      if (existingCommitments) {
        return existingCommitments
      }
    }

    this.polynomial = dkgOps.generatePolynomial(this.config.threshold)
    this.round = CeremonyRound.COMMITMENTS

    const payload: CommitmentPayload = {
      trusteeId: this.config.trusteeId,
      trusteeIndex: this.config.trusteeIndex,
      commitmentsHex: this.polynomial.commitmentsHex,
    }

    this.receivedCommitments.set(this.config.trusteeId, payload)
    return payload
  }

  receiveCommitments(payload: CommitmentPayload): void {
    if (this.receivedCommitments.has(payload.trusteeId)) {
      throw new Error(`duplicate commitments from ${payload.trusteeId}`)
    }

    this.receivedCommitments.set(payload.trusteeId, payload)
  }

  hasAllCommitments(): boolean {
    return this.receivedCommitments.size === this.config.trusteeCount
  }

  // ── Round 2: Compute & Send Encrypted Shares ────────────────────────────

  computeEncryptedShareFor(recipientId: string, recipientIndex: number): EncryptedSharePayload {
    if (!this.polynomial) {
      throw new Error('polynomial not generated yet')
    }

    const share = dkgOps.evaluateShare(
      this.polynomial.coefficients,
      this.config.threshold,
      recipientIndex,
    )

    const recipientPk = this.peerPublicKeys.get(recipientId)
    if (!recipientPk) {
      throw new Error(`no public key for recipient ${recipientId}`)
    }

    const context = dkgOps.buildShareContext(
      this.config.sessionId,
      this.config.trusteeId,
      recipientId,
    )

    const encrypted = dkgOps.encryptShare(share, this.keypair.secretKey, recipientPk, context)

    return {
      fromTrusteeId: this.config.trusteeId,
      fromTrusteeIndex: this.config.trusteeIndex,
      encryptedShareHex: bytesToHex(encrypted),
    }
  }

  computeOwnShare(): void {
    if (this.receivedShares.has(this.config.trusteeId)) {
      this.round = CeremonyRound.SHARES
      return
    }
    if (!this.polynomial) {
      throw new Error('polynomial not generated yet')
    }

    const ownShare = dkgOps.evaluateShare(
      this.polynomial.coefficients,
      this.config.threshold,
      this.config.trusteeIndex,
    )
    this.receivedShares.set(this.config.trusteeId, ownShare)
    this.round = CeremonyRound.SHARES
  }

  receiveEncryptedShare(payload: EncryptedSharePayload): void {
    if (this.receivedShares.has(payload.fromTrusteeId)) {
      throw new Error(`duplicate share from ${payload.fromTrusteeId}`)
    }

    const senderPk = this.peerPublicKeys.get(payload.fromTrusteeId)
    if (!senderPk) {
      throw new Error(`no public key for sender ${payload.fromTrusteeId}`)
    }

    const context = dkgOps.buildShareContext(
      this.config.sessionId,
      payload.fromTrusteeId,
      this.config.trusteeId,
    )

    const encrypted = hexToBytes(payload.encryptedShareHex)
    const share = dkgOps.decryptShare(encrypted, this.keypair.secretKey, senderPk, context)

    const senderCommitments = this.receivedCommitments.get(payload.fromTrusteeId)
    if (!senderCommitments) {
      throw new Error(`no commitments from ${payload.fromTrusteeId}`)
    }

    const commitmentsBytes = this.commitmentsToBytes(senderCommitments.commitmentsHex)
    const valid = dkgOps.verifyShare(
      share,
      this.config.trusteeIndex,
      commitmentsBytes,
      this.config.threshold,
    )

    if (!valid) {
      throw new Error(
        `share verification FAILED for share from ${payload.fromTrusteeId} → ${this.config.trusteeId}`,
      )
    }

    this.receivedShares.set(payload.fromTrusteeId, share)
  }

  hasAllShares(): boolean {
    return this.receivedShares.size === this.config.trusteeCount
  }

  // ── Round 3: Finalize ────────────────────────────────────────────────────

  finalize(): CeremonyResult {
    if (!this.hasAllShares()) {
      throw new Error(
        `cannot finalize: have ${this.receivedShares.size}/${this.config.trusteeCount} shares`,
      )
    }
    if (!this.hasAllCommitments()) {
      throw new Error('cannot finalize: missing commitments')
    }

    const shareBuffers: Uint8Array[] = []
    const sortedEntries = [...this.receivedShares.entries()]
      .sort(([leftId], [rightId]) => this.getTrusteeIndex(leftId) - this.getTrusteeIndex(rightId))

    for (const [, share] of sortedEntries) {
      shareBuffers.push(share)
    }

    const flat = new Uint8Array(shareBuffers.length * 32)
    for (let index = 0; index < shareBuffers.length; index++) {
      flat.set(shareBuffers[index], index * 32)
    }
    const localSecretShare = dkgOps.accumulateShares(flat)

    const constantCommitmentsFlat = this.buildConstantCommitmentsFlat()
    const jointPublicKey = dkgOps.computeJointPublicKey(constantCommitmentsFlat)
    const jointPublicKeyHex = bytesToHex(jointPublicKey)

    this.round = CeremonyRound.COMPLETE

    return {
      localSecretShare,
      jointPublicKey,
      jointPublicKeyHex,
      allCommitments: new Map(this.receivedCommitments),
      trustees: this.getSortedPeerRegistrations(),
    }
  }

  // ── Helpers ──────────────────────────────────────────────────────────────

  private restoreSnapshot(snapshot: CeremonyStateSnapshot): void {
    this.round = snapshot.round

    for (const registration of snapshot.peerRegistrations) {
      this.registerPeer(this.toRegistration(registration))
    }

    for (const commitment of snapshot.receivedCommitments) {
      this.receivedCommitments.set(commitment.trusteeId, commitment)
    }

    if (snapshot.ownCommitments) {
      this.receivedCommitments.set(snapshot.ownCommitments.trusteeId, snapshot.ownCommitments)
    }

    for (const receivedShare of snapshot.receivedShares) {
      this.receivedShares.set(receivedShare.trusteeId, new Uint8Array(hexToBytes(receivedShare.shareHex)))
    }

    if (snapshot.polynomialCoefficientsHex) {
      const ownCommitments = snapshot.ownCommitments ?? this.getOwnCommitments()
      this.polynomial = {
        coefficients: new Uint8Array(hexToBytes(snapshot.polynomialCoefficientsHex)),
        commitments: ownCommitments
          ? this.commitmentsToBytes(ownCommitments.commitmentsHex)
          : new Uint8Array(),
        commitmentsHex: ownCommitments?.commitmentsHex ?? [],
      }
    }
  }

  private toRegistration(registration: TrusteeInfo): TrusteeRegistration {
    const operationalPublicKey = new Uint8Array(hexToBytes(registration.operationalPublicKey))
    return {
      trusteeId: registration.trusteeId,
      trusteeIndex: registration.trusteeIndex,
      operationalPublicKey,
      operationalPublicKeyHex: registration.operationalPublicKey,
    }
  }

  private getSortedPeerRegistrations(): TrusteeRegistration[] {
    return [...this.peerRegistrations.values()]
      .sort((left, right) => left.trusteeIndex - right.trusteeIndex)
  }

  private getSortedCommitments(): CommitmentPayload[] {
    return [...this.receivedCommitments.values()]
      .sort((left, right) => left.trusteeIndex - right.trusteeIndex)
  }

  private getSortedReceivedShares(): Array<{ trusteeId: string; shareHex: string }> {
    return [...this.receivedShares.entries()]
      .sort(([leftId], [rightId]) => this.getTrusteeIndex(leftId) - this.getTrusteeIndex(rightId))
      .map(([trusteeId, share]) => ({
        trusteeId,
        shareHex: bytesToHex(share),
      }))
  }

  private getTrusteeIndex(trusteeId: string): number {
    if (trusteeId === this.config.trusteeId) {
      return this.config.trusteeIndex
    }

    return this.getPeerIndex(trusteeId)
  }

  private commitmentsToBytes(commitmentsHex: string[]): Uint8Array {
    const out = new Uint8Array(commitmentsHex.length * POINT_BYTES)
    for (let index = 0; index < commitmentsHex.length; index++) {
      const bytes = hexToBytes(commitmentsHex[index])
      out.set(bytes, index * POINT_BYTES)
    }
    return out
  }

  private buildConstantCommitmentsFlat(): Uint8Array {
    const sortedCommitments = [...this.receivedCommitments.values()]
      .sort((left, right) => left.trusteeIndex - right.trusteeIndex)
    const out = new Uint8Array(sortedCommitments.length * POINT_BYTES)

    for (let index = 0; index < sortedCommitments.length; index++) {
      const c0Bytes = hexToBytes(sortedCommitments[index].commitmentsHex[0])
      out.set(c0Bytes, index * POINT_BYTES)
    }

    return out
  }

  /** Securely wipe polynomial coefficients from memory */
  destroy(): void {
    if (this.polynomial) {
      this.polynomial.coefficients.fill(0)
      this.polynomial = null
    }

    for (const share of this.receivedShares.values()) {
      share.fill(0)
    }

    this.receivedShares.clear()
  }
}

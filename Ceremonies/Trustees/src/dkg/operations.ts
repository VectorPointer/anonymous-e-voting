/**
 * Wrapper around crypto-core DKG WASM bindings.
 *
 * Encapsulates all calls to the native crypto module so the rest of
 * the codebase never touches raw byte slicing.
 */
import * as cryptoCore from 'crypto-core'
import { bytesToHex, hexToBytes, DKG_SHARE_BYTES, DKG_POINT_BYTES } from '../../../../Shared/crypto/dkg-contracts.js'

const FR_BYTES = DKG_SHARE_BYTES
const POINT_BYTES = DKG_POINT_BYTES
const KEYPAIR_BYTES = FR_BYTES + POINT_BYTES

const dkg = new cryptoCore.DkgCeremony()

// ── Types ────────────────────────────────────────────────────────────────────

export interface OperationalKeypair {
  secretKey: Uint8Array  // 32 bytes
  publicKey: Uint8Array  // 64 bytes
  publicKeyHex: string
}

export interface PolynomialOutput {
  coefficients: Uint8Array  // t * 32 bytes (SECRET)
  commitments: Uint8Array   // t * 64 bytes (PUBLIC)
  commitmentsHex: string[]
}

// ── Keypair ──────────────────────────────────────────────────────────────────

export function generateKeypair(): OperationalKeypair {
  const raw = dkg.generateKeypair()
  const secretKey = raw.slice(0, FR_BYTES)
  const publicKey = raw.slice(FR_BYTES, KEYPAIR_BYTES)
  return {
    secretKey: new Uint8Array(secretKey),
    publicKey: new Uint8Array(publicKey),
    publicKeyHex: bytesToHex(publicKey),
  }
}

export function restoreKeypair(secretKeyHex: string, publicKeyHex: string): OperationalKeypair {
  const secretKey = new Uint8Array(hexToBytes(secretKeyHex))
  const publicKey = new Uint8Array(hexToBytes(publicKeyHex))

  if (secretKey.length !== FR_BYTES) {
    throw new Error(`operational secret key must be exactly ${FR_BYTES} bytes`)
  }
  if (publicKey.length !== POINT_BYTES) {
    throw new Error(`operational public key must be exactly ${POINT_BYTES} bytes`)
  }

  return {
    secretKey,
    publicKey,
    publicKeyHex: bytesToHex(publicKey),
  }
}

// ── Polynomial ───────────────────────────────────────────────────────────────

export function generatePolynomial(threshold: number): PolynomialOutput {
  const raw = dkg.generatePolynomial(threshold)
  const coeffsLen = threshold * FR_BYTES
  const coefficients = new Uint8Array(raw.slice(0, coeffsLen))
  const commitments = new Uint8Array(raw.slice(coeffsLen))

  const commitmentsHex: string[] = []
  for (let i = 0; i < threshold; i++) {
    const start = i * POINT_BYTES
    commitmentsHex.push(bytesToHex(commitments.slice(start, start + POINT_BYTES)))
  }

  return { coefficients, commitments, commitmentsHex }
}

// ── Shares ───────────────────────────────────────────────────────────────────

export function evaluateShare(
  coefficients: Uint8Array,
  threshold: number,
  trusteeIndex: number,
): Uint8Array {
  return new Uint8Array(dkg.evaluateShare(coefficients, threshold, trusteeIndex))
}

export function encryptShare(
  shareBytes: Uint8Array,
  senderSk: Uint8Array,
  recipientPk: Uint8Array,
  context: Uint8Array,
): Uint8Array {
  return new Uint8Array(dkg.encryptShare(shareBytes, senderSk, recipientPk, context))
}

export function decryptShare(
  encrypted: Uint8Array,
  recipientSk: Uint8Array,
  senderPk: Uint8Array,
  context: Uint8Array,
): Uint8Array {
  return new Uint8Array(dkg.decryptShare(encrypted, recipientSk, senderPk, context))
}

export function verifyShare(
  shareBytes: Uint8Array,
  recipientIndex: number,
  commitmentsBytes: Uint8Array,
  threshold: number,
): boolean {
  return dkg.verifyShare(shareBytes, recipientIndex, commitmentsBytes, threshold)
}

export function accumulateShares(sharesFlat: Uint8Array): Uint8Array {
  return new Uint8Array(dkg.accumulateShares(sharesFlat))
}

// ── Joint Key ────────────────────────────────────────────────────────────────

export function computeJointPublicKey(constantCommitmentsFlat: Uint8Array): Uint8Array {
  return new Uint8Array(dkg.computeJointPublicKey(constantCommitmentsFlat))
}

export function computeJointPublicKeyHex(constantCommitmentsFlat: Uint8Array): string {
  return bytesToHex(computeJointPublicKey(constantCommitmentsFlat))
}

// ── Tally Compatibility ──────────────────────────────────────────────────────

export function shareToTallyKey(shareBytes: Uint8Array): Uint8Array {
  return new Uint8Array(dkg.shareToTallyKey(shareBytes))
}

// ── Context Builder ──────────────────────────────────────────────────────────

export function buildShareContext(
  sessionId: string,
  senderId: string,
  recipientId: string,
): Uint8Array {
  return new TextEncoder().encode(`${sessionId}|${senderId}|${recipientId}`)
}

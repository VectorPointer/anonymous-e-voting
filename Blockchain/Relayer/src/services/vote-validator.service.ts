import { normalizeFieldHex32, normalizeHex } from '../../../../Shared/crypto/hex.js'

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
import { MAX_CANDIDATES, PROTOCOL_SPEC_VERSION } from '../../../../Shared/crypto/protocol.js'
import { InvalidPayloadError } from '../domain/errors.js'
import type { VoteCiphertext, VoteCiphertextPoint, VoteSubmissionPayload } from '../types/votePacket.js'

const TALLY_PUBLIC_KEY_BYTES = 64

function asString(value: unknown, label: string): string {
  if (typeof value !== 'string') {
    throw new InvalidPayloadError(`${label} must be a string`)
  }
  return value
}

function normalizePoint(value: unknown, label: string): VoteCiphertextPoint {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new InvalidPayloadError(`${label} must be an object`)
  }
  const record = value as Record<string, unknown>
  return {
    x: normalizeFieldHex32(asString(record.x, `${label}.x`), `${label}.x`),
    y: normalizeFieldHex32(asString(record.y, `${label}.y`), `${label}.y`),
  }
}

function normalizeCiphertext(value: unknown, label: string): VoteCiphertext {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new InvalidPayloadError(`${label} must be an object`)
  }
  const record = value as Record<string, unknown>
  return {
    R: normalizePoint(record.R, `${label}.R`),
    C: normalizePoint(record.C, `${label}.C`),
  }
}

function normalizeTallyPublicKey(value: unknown): string {
  const normalized = normalizeHex(asString(value, 'tallyPublicKey'), 'tallyPublicKey')
  if (normalized.length !== 2 + 2 * TALLY_PUBLIC_KEY_BYTES) {
    throw new InvalidPayloadError('tallyPublicKey must be a 64-byte 0x-prefixed hex string')
  }

  return normalized
}

/**
 * Structural validation of the canonical VotePacket.
 *
 * Throws InvalidPayloadError with a specific reason so the HTTP layer
 * can translate it to a 400 response with a stable error code.
 */
export function validateVoteSubmissionPayload(payload: unknown): VoteSubmissionPayload {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new InvalidPayloadError('Payload must be an object')
  }

  const record = payload as Record<string, unknown>

  if (record.specVersion !== PROTOCOL_SPEC_VERSION) {
    throw new InvalidPayloadError(`specVersion must be "${PROTOCOL_SPEC_VERSION}"`)
  }
  if (!Array.isArray(record.ciphertexts) || record.ciphertexts.length === 0) {
    throw new InvalidPayloadError('ciphertexts must be a non-empty array')
  }
  if (record.ciphertexts.length !== MAX_CANDIDATES) {
    throw new InvalidPayloadError(`ciphertexts must contain exactly ${MAX_CANDIDATES} slots for the fixed ballot`)
  }

  const portalElectionId = asString(record.portalElectionId, 'portalElectionId')
  if (!UUID_REGEX.test(portalElectionId)) {
    throw new InvalidPayloadError('portalElectionId must be a valid UUID')
  }

  return {
    specVersion: PROTOCOL_SPEC_VERSION,
    portalElectionId,
    merkleRoot: normalizeFieldHex32(asString(record.merkleRoot, 'merkleRoot'), 'merkleRoot'),
    nullifier: normalizeFieldHex32(asString(record.nullifier, 'nullifier'), 'nullifier'),
    tallyPublicKey: normalizeTallyPublicKey(record.tallyPublicKey),
    ciphertexts: record.ciphertexts.map((ciphertext, index) => normalizeCiphertext(ciphertext, `ciphertexts[${index}]`)),
    zkProof: normalizeHex(asString(record.zkProof, 'zkProof'), 'zkProof'),
  }
}

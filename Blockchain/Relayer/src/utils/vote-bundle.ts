import { deriveProtocolElectionId, fieldHexToBytes, hexToBytes, normalizeFieldHex32, normalizeHex } from '../../../../Shared/crypto/hex.js'
import type { VoteSubmissionPayload } from '../types/votePacket.js'

function concatBytes(parts: Uint8Array[]): Uint8Array {
  const totalLength = parts.reduce((sum, part) => sum + part.length, 0)
  const buffer = new Uint8Array(totalLength)
  let offset = 0
  for (const part of parts) {
    buffer.set(part, offset)
    offset += part.length
  }
  return buffer
}

function encodeU32LE(value: number): Uint8Array {
  const bytes = new Uint8Array(4)
  new DataView(bytes.buffer).setUint32(0, value, true)
  return bytes
}

function fieldHexToBundleBytes(value: string, label: string): Uint8Array {
  return fieldHexToBytes(normalizeFieldHex32(value, label), label)
}

/**
 * Reconstruct the canonical `VoteProofBundle` byte layout expected by
 * `crypto-core`'s Node VotePacket. This mirrors the serialization the
 * voter client produced in the browser when building the submission.
 */
export function buildVoteProofBundle(payload: VoteSubmissionPayload): Uint8Array {
  const proofBytes = hexToBytes(normalizeHex(payload.zkProof, 'zkProof'))
  const protocolElectionId = deriveProtocolElectionId(payload.portalElectionId)
  const ciphertextParts = payload.ciphertexts.flatMap(({ R, C }, index) => ([
    fieldHexToBundleBytes(R.x, `ciphertexts[${index}].R.x`),
    fieldHexToBundleBytes(R.y, `ciphertexts[${index}].R.y`),
    fieldHexToBundleBytes(C.x, `ciphertexts[${index}].C.x`),
    fieldHexToBundleBytes(C.y, `ciphertexts[${index}].C.y`),
  ]))

  return concatBytes([
    encodeU32LE(proofBytes.length),
    proofBytes,
    hexToBytes(normalizeHex(payload.tallyPublicKey, 'tallyPublicKey')),
    fieldHexToBundleBytes(payload.merkleRoot, 'merkleRoot'),
    fieldHexToBundleBytes(payload.nullifier, 'nullifier'),
    fieldHexToBundleBytes(protocolElectionId, 'protocolElectionId'),
    ...ciphertextParts,
  ])
}

/**
 * Wrapper around crypto-core WASM bindings for threshold decryption.
 *
 * Uses DkgCeremony.computePartialDecryption (already existing) for partial decryption
 * and ThresholdOps for ZKP share correctness proofs (new functionality per spec §3.11).
 */
import * as cryptoCore from 'crypto-core'
import { bytesToHex, hexToBytes } from '../../../../Shared/crypto/dkg-contracts.js'

const POINT_BYTES = 64
const PROOF_BYTES = 128

const dkg = new cryptoCore.DkgCeremony()
const threshold = new cryptoCore.ThresholdOps()

export function computePartialDecryption(
  secretShare: Uint8Array,
  aggregatedR: Uint8Array,
): Uint8Array {
  if (secretShare.length !== 32) {
    throw new Error('secret share must be 32 bytes')
  }
  if (aggregatedR.length !== POINT_BYTES) {
    throw new Error('aggregated R must be 64 bytes')
  }

  return new Uint8Array(dkg.computePartialDecryption(secretShare, aggregatedR))
}

export function generateShareCorrectnessProof(
  secretShare: Uint8Array,
  partialDecryption: Uint8Array,
  aggregatedR: Uint8Array,
  protocolElectionId: string,
  trusteeId: string,
): Uint8Array {
  if (secretShare.length !== 32) {
    throw new Error('secret share must be 32 bytes')
  }
  if (partialDecryption.length !== POINT_BYTES) {
    throw new Error('partial decryption must be 64 bytes')
  }
  if (aggregatedR.length !== POINT_BYTES) {
    throw new Error('aggregated R must be 64 bytes')
  }

  const protocolElectionIdBytes = new TextEncoder().encode(protocolElectionId)

  return new Uint8Array(
    threshold.generateShareCorrectnessProof(
      secretShare,
      partialDecryption,
      aggregatedR,
      protocolElectionIdBytes,
      trusteeId,
    ),
  )
}

export function verifyShareCorrectnessProof(
  proof: Uint8Array,
  partialDecryption: Uint8Array,
  aggregatedR: Uint8Array,
  protocolElectionId: string,
  trusteeId: string,
): boolean {
  if (proof.length !== PROOF_BYTES) {
    throw new Error(`share correctness proof must be ${PROOF_BYTES} bytes`)
  }
  if (partialDecryption.length !== POINT_BYTES) {
    throw new Error('partial decryption must be 64 bytes')
  }
  if (aggregatedR.length !== POINT_BYTES) {
    throw new Error('aggregated R must be 64 bytes')
  }

  const protocolElectionIdBytes = new TextEncoder().encode(protocolElectionId)

  return threshold.verifyShareCorrectnessProof(
    proof,
    partialDecryption,
    aggregatedR,
    protocolElectionIdBytes,
    trusteeId,
  )
}

export function parseAggregatedCiphertexts(
  ciphertextsHex: string[],
): Uint8Array[] {
  return ciphertextsHex.map((hex) => new Uint8Array(hexToBytes(hex)))
}

export function serializeAggregatedCiphertexts(
  ciphertexts: Uint8Array[],
): string[] {
  return ciphertexts.map((ct) => bytesToHex(ct))
}

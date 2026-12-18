import * as cryptoCore from 'crypto-core'

/**
 * Thin wrapper around `crypto-core`'s native `combinePartialsAndDecrypt`.
 *
 * Keeping this behind a service boundary means the rest of the codebase
 * never talks to the WASM API directly, and we can swap the backing
 * implementation (e.g. for tests) without touching the ceremony layer.
 *
 * Per SPEC §3.11: the combined secret key `sk_tally` is NEVER reconstructed
 * in any single location. The router only sees partial decryptions and
 * Lagrange coefficients and feeds them to the native primitive that
 * produces the cleartext counts directly.
 */
const POINT_BYTES = 64
const FR_BYTES = 32
const COUNT_BYTES = 8

const tally = new cryptoCore.Tally()

export interface CombineInput {
  readonly aggregatedCiphertextsFlat: Uint8Array
  readonly partialsByParticipantFlat: Uint8Array
  readonly lagrangeCoefficientsFlat: Uint8Array
  readonly participantCount: number
  readonly candidateCount: number
  readonly maxVoters: number
}

export interface CombineResult {
  readonly votesPerCandidate: bigint[]
}

export class PartialDecryptionCombiner {
  combine(input: CombineInput): CombineResult {
    const expectedSumsLen = input.candidateCount * 4 * FR_BYTES
    if (input.aggregatedCiphertextsFlat.length !== expectedSumsLen) {
      throw new Error(
        `aggregatedCiphertextsFlat must be ${expectedSumsLen} bytes (got ${input.aggregatedCiphertextsFlat.length})`,
      )
    }
    const expectedPartialsLen = input.participantCount * input.candidateCount * POINT_BYTES
    if (input.partialsByParticipantFlat.length !== expectedPartialsLen) {
      throw new Error(
        `partialsByParticipantFlat must be ${expectedPartialsLen} bytes (got ${input.partialsByParticipantFlat.length})`,
      )
    }
    if (input.lagrangeCoefficientsFlat.length !== input.participantCount * FR_BYTES) {
      throw new Error(
        `lagrangeCoefficientsFlat must be ${input.participantCount * FR_BYTES} bytes`,
      )
    }

    const raw = new Uint8Array(
      tally.combinePartialsAndDecrypt(
        input.aggregatedCiphertextsFlat,
        input.partialsByParticipantFlat,
        input.lagrangeCoefficientsFlat,
        input.participantCount,
        input.maxVoters,
      ),
    )

    if (raw.length !== input.candidateCount * COUNT_BYTES) {
      throw new Error('crypto-core returned an unexpected count buffer length')
    }

    const votesPerCandidate: bigint[] = []
    for (let index = 0; index < input.candidateCount; index += 1) {
      let value = 0n
      for (let byte = 0; byte < COUNT_BYTES; byte += 1) {
        value |= BigInt(raw[index * COUNT_BYTES + byte]) << (8n * BigInt(byte))
      }
      votesPerCandidate.push(value)
    }
    return { votesPerCandidate }
  }

  computeLagrangeCoefficientsFlat(trusteeIndexes: number[]): Uint8Array {
    const indicesFlat = new Uint8Array(trusteeIndexes.length * FR_BYTES)
    for (let i = 0; i < trusteeIndexes.length; i += 1) {
      const index = trusteeIndexes[i]
      if (!Number.isInteger(index) || index < 1) {
        throw new Error(`trusteeIndexes[${i}] must be a positive integer`)
      }
      // Little-endian 32-byte encoding of the trustee's x-coordinate.
      let value = BigInt(index)
      for (let byte = 0; byte < FR_BYTES; byte += 1) {
        indicesFlat[i * FR_BYTES + byte] = Number(value & 0xffn)
        value >>= 8n
      }
    }
    return new Uint8Array(tally.computeLagrangeCoeffs(indicesFlat))
  }
}

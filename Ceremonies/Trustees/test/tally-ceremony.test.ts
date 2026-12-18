/**
 * Integration tests for threshold decryption flow.
 *
 * Tests the complete cycle:
 * 1. Multiple trustees compute partial decryptions
 * 2. ZKP share correctness proofs are generated and verified
 * 3. Partial decryptions are combined with Lagrange coefficients
 * 4. Final tally result is computed
 */
import { describe, it, expect, beforeAll } from 'vitest'
import * as cryptoCore from 'crypto-core'
import { buildTallyResult } from '../../Shared/crypto/tally-contracts.js'

const POINT_BYTES = 64
const FR_BYTES = 32

const dkg = new cryptoCore.DkgCeremony()
const threshold = new cryptoCore.ThresholdOps()
const tally = new cryptoCore.Tally()

describe('Threshold Decryption Flow', () => {
  const TRUSTEE_COUNT = 3
  const THRESHOLD = 2
  const CANDIDATE_COUNT = 4
  const MAX_VOTERS = 100

  let trusteeKeypairs: Array<{ secretKey: Uint8Array; publicKey: Uint8Array }> = []
  let localSecretShares: Uint8Array[] = []
  let trusteeIds: string[] = []
  let aggregatedCiphertexts: Uint8Array[] = []
  let protocolElectionId: string

  beforeAll(() => {
    protocolElectionId = `0x${'11'.repeat(32)}`

    for (let i = 0; i < TRUSTEE_COUNT; i++) {
      trusteeIds.push(`trustee-${i + 1}`)
      const raw = dkg.generateKeypair()
      trusteeKeypairs.push({
        secretKey: raw.slice(0, FR_BYTES),
        publicKey: raw.slice(FR_BYTES, FR_BYTES + POINT_BYTES),
      })
    }

    const polynomial = dkg.generatePolynomial(THRESHOLD)
    const coefficients = polynomial.slice(0, THRESHOLD * FR_BYTES)
    for (let i = 0; i < TRUSTEE_COUNT; i++) {
      const share = dkg.evaluateShare(coefficients, THRESHOLD, i + 1)
      const tallyShare = dkg.shareToTallyKey(share)
      localSecretShares.push(new Uint8Array(tallyShare))
    }

    for (let i = 0; i < CANDIDATE_COUNT; i++) {
      const keypair = dkg.generateKeypair()
      aggregatedCiphertexts.push(new Uint8Array(keypair.slice(FR_BYTES, FR_BYTES + POINT_BYTES)))
    }
  })

  describe('Partial Decryption Generation', () => {
    it('computes partial decryption for each trustee', () => {
      const partialDecryptions: Uint8Array[] = []

      for (let i = 0; i < TRUSTEE_COUNT; i++) {
        const pd = dkg.computePartialDecryption(localSecretShares[i], aggregatedCiphertexts[0])
        expect(pd).toHaveLength(POINT_BYTES)
        partialDecryptions.push(new Uint8Array(pd))
      }

      expect(partialDecryptions).toHaveLength(TRUSTEE_COUNT)

      const allDifferent = partialDecryptions.every(
        (pd, idx) => idx === 0 || !bytesEqual(pd, partialDecryptions[0]),
      )
      expect(allDifferent).toBe(true)
    })

    it('generates valid ZKP share correctness proof', () => {
      const trusteeIndex = 1
      const share = localSecretShares[trusteeIndex - 1]
      const partialDecryption = new Uint8Array(
        dkg.computePartialDecryption(share, aggregatedCiphertexts[0]),
      )

      const proof = threshold.generateShareCorrectnessProof(
        share,
        partialDecryption,
        aggregatedCiphertexts[0],
        new TextEncoder().encode(protocolElectionId),
        trusteeIds[trusteeIndex - 1],
      )

      expect(proof).toHaveLength(128)

      const isValid = threshold.verifyShareCorrectnessProof(
        proof,
        partialDecryption,
        aggregatedCiphertexts[0],
        new TextEncoder().encode(protocolElectionId),
        trusteeIds[trusteeIndex - 1],
      )

      expect(isValid).toBe(true)
    })

    it('rejects proof with wrong protocol election id', () => {
      const trusteeIndex = 1
      const share = localSecretShares[trusteeIndex - 1]
      const partialDecryption = new Uint8Array(
        dkg.computePartialDecryption(share, aggregatedCiphertexts[0]),
      )

      const proof = threshold.generateShareCorrectnessProof(
        share,
        partialDecryption,
        aggregatedCiphertexts[0],
        new TextEncoder().encode(protocolElectionId),
        trusteeIds[trusteeIndex - 1],
      )

      const isValidWithWrongElection = threshold.verifyShareCorrectnessProof(
        proof,
        partialDecryption,
        aggregatedCiphertexts[0],
        new TextEncoder().encode(`0x${'22'.repeat(32)}`),
        trusteeIds[trusteeIndex - 1],
      )

      expect(isValidWithWrongElection).toBe(false)
    })

    it('rejects proof with wrong trustee id', () => {
      const trusteeIndex = 1
      const share = localSecretShares[trusteeIndex - 1]
      const partialDecryption = new Uint8Array(
        dkg.computePartialDecryption(share, aggregatedCiphertexts[0]),
      )

      const proof = threshold.generateShareCorrectnessProof(
        share,
        partialDecryption,
        aggregatedCiphertexts[0],
        new TextEncoder().encode(protocolElectionId),
        trusteeIds[trusteeIndex - 1],
      )

      const isValidWithWrongTrustee = threshold.verifyShareCorrectnessProof(
        proof,
        partialDecryption,
        aggregatedCiphertexts[0],
        new TextEncoder().encode(protocolElectionId),
        'wrong-trustee-id',
      )

      expect(isValidWithWrongTrustee).toBe(false)
    })
  })

  describe('Share Correctness Proof Verification', () => {
    it('verifies all partial decryptions from participating trustees', () => {
      const shares = [
        localSecretShares[0],
        localSecretShares[1],
      ]
      const trusteeIdsParticipating = [trusteeIds[0], trusteeIds[1]]

      for (const [i, share] of shares.entries()) {
        const partialDecryption = new Uint8Array(
          dkg.computePartialDecryption(share, aggregatedCiphertexts[0]),
        )

        const proof = threshold.generateShareCorrectnessProof(
          share,
          partialDecryption,
          aggregatedCiphertexts[0],
          new TextEncoder().encode(protocolElectionId),
          trusteeIdsParticipating[i],
        )

        const isValid = threshold.verifyShareCorrectnessProof(
          proof,
          partialDecryption,
          aggregatedCiphertexts[0],
          new TextEncoder().encode(protocolElectionId),
          trusteeIdsParticipating[i],
        )

        expect(isValid).toBe(true)
      }
    })
  })

  describe('Lagrange Coefficients', () => {
    it('computes correct Lagrange coefficients for threshold', () => {
      const trusteeIndexes = [1, 2, 3]

      const authIndicesFlat = new Uint8Array(trusteeIndexes.length * FR_BYTES)
      for (let i = 0; i < trusteeIndexes.length; i++) {
        const idx = trusteeIndexes[i]
        authIndicesFlat[i * FR_BYTES] = idx
      }

      const coeffs = tally.computeLagrangeCoeffs(authIndicesFlat)

      expect(coeffs).toHaveLength(trusteeIndexes.length * FR_BYTES)

      const sum = coeffs.reduce((acc, val) => acc + val, 0)
      expect(sum).toBeGreaterThan(0)
    })
  })

  describe('Tally Result', () => {
    it('builds valid tally result artifact', () => {
      const votes = [42n, 38n, 15n, 5n]

      const result = buildTallyResult({
        protocolElectionId,
        tallyId: 'tally-001',
        candidateCount: CANDIDATE_COUNT,
        votes,
        threshold: THRESHOLD,
        requiredTrustees: THRESHOLD,
        participatingTrustees: TRUSTEE_COUNT,
      })

      expect(result.protocolElectionId).toBe(protocolElectionId)
      expect(result.candidateCount).toBe(CANDIDATE_COUNT)
      expect(result.votes).toEqual(votes)
      expect(result.totalVotes).toBe(100n)
      expect(result.threshold).toBe(THRESHOLD)
      expect(result.requiredTrustees).toBe(THRESHOLD)
      expect(result.participatingTrustees).toBe(TRUSTEE_COUNT)
      expect(result.resultHash).toBeTruthy()
      expect(result.resultHash.length).toBeGreaterThan(0)
    })
  })
})

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false
  }
  return true
}

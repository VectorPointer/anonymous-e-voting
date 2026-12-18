import assert from 'node:assert/strict'
import test from 'node:test'
import { MAX_CANDIDATES, PROTOCOL_SPEC_VERSION } from '../../../Shared/crypto/protocol.js'
import { InvalidPayloadError } from '../src/domain/errors.js'
import { validateVoteSubmissionPayload } from '../src/services/vote-validator.service.js'

function field(index: number): string {
  return `0x${index.toString(16).padStart(64, '0')}`
}

function buildCiphertext(index: number) {
  return {
    R: { x: field(index * 4 + 1), y: field(index * 4 + 2) },
    C: { x: field(index * 4 + 3), y: field(index * 4 + 4) },
  }
}

const TALLY_PUBLIC_KEY = `0x${'11'.repeat(64)}`

test('rejects vote payloads that do not match the fixed MAX_CANDIDATES width', () => {
  assert.throws(
    () => validateVoteSubmissionPayload({
      specVersion: PROTOCOL_SPEC_VERSION,
      portalElectionId: 'aaaaaaaa-0000-0000-0000-000000000001',
      merkleRoot: field(2),
      nullifier: field(3),
      tallyPublicKey: TALLY_PUBLIC_KEY,
      ciphertexts: [buildCiphertext(0)],
      zkProof: '0x1234',
    }),
    (error: unknown) => {
      assert.ok(error instanceof InvalidPayloadError)
      assert.match(error.publicMessage, new RegExp(`exactly ${MAX_CANDIDATES} slots`))
      return true
    },
  )
})

test('accepts vote payloads that use the fixed MAX_CANDIDATES width', () => {
  const payload = validateVoteSubmissionPayload({
    specVersion: PROTOCOL_SPEC_VERSION,
    portalElectionId: 'aaaaaaaa-0000-0000-0000-000000000001',
    merkleRoot: field(2),
    nullifier: field(3),
    tallyPublicKey: TALLY_PUBLIC_KEY,
    ciphertexts: Array.from({ length: MAX_CANDIDATES }, (_, index) => buildCiphertext(index)),
    zkProof: '0x1234',
  })

  assert.equal(payload.ciphertexts.length, MAX_CANDIDATES)
})

import assert from 'node:assert/strict'
import test from 'node:test'
import { CryptoCoreUnavailableError, InvalidPayloadError, VerificationError } from '../src/domain/errors.js'
import { prepareVoteSubmission } from '../src/services/vote-preparation.service.js'
import type { VoteContractCallExport, VoteSubmissionPayload } from '../src/types/votePacket.js'

function createPayload(): VoteSubmissionPayload {
  const field = (suffix: string) => `0x${suffix.padStart(64, '0')}`
  return {
    specVersion: '2',
    portalElectionId: 'aaaaaaaa-0000-0000-0000-000000000001',
    merkleRoot: field('02'),
    nullifier: field('03'),
    tallyPublicKey: `0x${'11'.repeat(64)}`,
    zkProof: '0x1234',
    ciphertexts: [
      {
        R: { x: field('04'), y: field('05') },
        C: { x: field('06'), y: field('07') },
      },
    ],
  }
}

function createContractCallExport(): VoteContractCallExport {
  return {
    publicInputs: ['0x01', '0x02', '0x03', '0x04', '0x05', '0x06', '0x07'],
    proof: {
      A: ['0x08', '0x09'],
      B: [['0x0a', '0x0b'], ['0x0c', '0x0d']],
      C: ['0x0e', '0x0f'],
    },
  }
}

test('classifies VotePacket parsing failures as invalid payload', async () => {
  await assert.rejects(
    () => prepareVoteSubmission(createPayload(), {
      voteKeysBundle: null,
      loadRuntime: async () => ({
        VotePacket: class {
          static fromBundle(): never {
            throw new Error('vote proof bundle wrong length: expected 388, got 4')
          }
        },
      }),
    }),
    (error: unknown) => {
      assert.ok(error instanceof InvalidPayloadError)
      assert.match(error.publicMessage, /VotePacket rejected the canonical vote payload/)
      return true
    },
  )
})

test('classifies missing verifyBundle support as crypto-core unavailable', async () => {
  const contractCall = createContractCallExport()

  await assert.rejects(
    () => prepareVoteSubmission(createPayload(), {
      voteKeysBundle: Uint8Array.from([1, 2, 3]),
      loadRuntime: async () => ({
        VotePacket: class {
          static fromBundle() {
            return {
              exportContractCall: () => JSON.stringify(contractCall),
            }
          }
        },
        Vote: {},
      }),
    }),
    (error: unknown) => {
      assert.ok(error instanceof CryptoCoreUnavailableError)
      assert.match(error.publicMessage, /does not expose Vote\.verifyBundle/)
      return true
    },
  )
})

test('classifies exportContractCall proof failures as invalid payload', async () => {
  await assert.rejects(
    () => prepareVoteSubmission(createPayload(), {
      voteKeysBundle: null,
      loadRuntime: async () => ({
        VotePacket: class {
          static fromBundle() {
            return {
              exportContractCall: () => {
                throw new Error('Invalid vote proof bytes: truncated proof')
              },
            }
          }
        },
      }),
    }),
    (error: unknown) => {
      assert.ok(error instanceof InvalidPayloadError)
      assert.match(error.publicMessage, /rejected the zero-knowledge proof/)
      return true
    },
  )
})

test('classifies malformed contract-call exports as crypto-core unavailable', async () => {
  await assert.rejects(
    () => prepareVoteSubmission(createPayload(), {
      voteKeysBundle: null,
      loadRuntime: async () => ({
        VotePacket: class {
          static fromBundle() {
            return {
              exportContractCall: () => JSON.stringify({
                publicInputs: [1, 2, 3],
                proof: {
                  A: ['0x08', '0x09'],
                  B: [['0x0a', '0x0b'], ['0x0c', '0x0d']],
                  C: ['0x0e', '0x0f'],
                },
              }),
            }
          }
        },
      }),
    }),
    (error: unknown) => {
      assert.ok(error instanceof CryptoCoreUnavailableError)
      assert.match(error.publicMessage, /invalid contract call export/)
      return true
    },
  )
})

test('surfaces verifier rejection as verification error and ignores free cleanup failures', async () => {
  let released = false
  const originalWarn = console.warn
  console.warn = () => undefined

  try {
    await assert.rejects(
      () => prepareVoteSubmission(createPayload(), {
        voteKeysBundle: Uint8Array.from([1, 2, 3]),
        loadRuntime: async () => ({
          VotePacket: class {
            static fromBundle() {
              return {
                exportContractCall: () => JSON.stringify(createContractCallExport()),
                free: () => {
                  released = true
                  throw new Error('cleanup failed')
                },
              }
            }
          },
          Vote: {
            verifyBundle: () => false,
          },
        }),
      }),
      (error: unknown) => {
        assert.ok(error instanceof VerificationError)
        assert.match(error.publicMessage, /Groth16 verification failed off-chain/)
        return true
      },
    )

    assert.equal(released, true)
  } finally {
    console.warn = originalWarn
  }
})

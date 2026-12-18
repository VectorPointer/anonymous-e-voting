import assert from 'node:assert/strict'
import test from 'node:test'
import { ReceiptService } from '../src/services/receipt.service.js'
import type { VoteIntentStore } from '../src/services/vote-intent-store.service.js'
import type { VoteContractCallExport, VoteSubmissionPayload } from '../src/types/votePacket.js'
import { CastVote } from '../src/use-cases/cast-vote.js'

const PAYLOAD: VoteSubmissionPayload = {
  specVersion: '2',
  portalElectionId: 'aaaaaaaa-0000-0000-0000-000000000001',
  merkleRoot: '0x02',
  nullifier: '0x03',
  tallyPublicKey: `0x${'11'.repeat(64)}`,
  ciphertexts: [],
  zkProof: '0x04',
}

const CONTRACT_CALL: VoteContractCallExport = {
  publicInputs: ['0x01', '0x02', '0x03'],
  proof: {
    A: ['0x04', '0x05'],
    B: [['0x06', '0x07'], ['0x08', '0x09']],
    C: ['0x0a', '0x0b'],
  },
}

function createVoteStore(overrides: Partial<VoteIntentStore> = {}): VoteIntentStore {
  return {
    initialize: async () => {},
    isReady: async () => true,
    runExclusive: async (_lockName, task) => {
      await task()
      return true
    },
    hasActiveWork: async () => false,
    getWorkloadSummary: async () => ({
      chainRef: 'premium-test',
      queued: 0,
      broadcasting: 0,
      pendingConfirmation: 0,
      confirmed: 0,
      reverted: 0,
      active: 0,
    }),
    findVoteIntentReceipt: async () => null,
    enqueueVoteIntent: async (input) => ({
      kind: 'queued',
      receipt: {
        id: '11111111-1111-1111-1111-111111111111',
        relayerTxId: '22222222-2222-2222-2222-222222222222',
        portalElectionId: input.portalElectionId,
        nullifier: input.nullifier,
        acceptedAt: input.acceptedAt,
        txHash: null,
      },
    }),
    prepareNextBroadcast: async () => ({ kind: 'none' }),
    getNextNonce: async () => null,
    findRecoverableBroadcastByNonce: async () => null,
    markIntentPendingConfirmation: async () => {},
    markIntentConfirmed: async () => {},
    markIntentRevertedByTxHash: async () => {},
    listRecoverableBroadcasts: async () => [],
    listPendingConfirmations: async () => [],
    readVoteStatus: async () => null,
    ...overrides,
  }
}

test('validates, prepares and enqueues a vote intent without broadcasting on the HTTP path', async () => {
  const calls: string[] = []
  let queuedPayload: unknown = null

  const castVote = new CastVote({
    electionResolver: {
      resolve: async () => {
        calls.push('resolve')
        return {
          portalElectionId: PAYLOAD.portalElectionId,
          state: 'VOTING',
          chainRef: 'premium-test',
          chainId: 1337,
          tier: 'premium' as const,
          electionAddress: '0x1111111111111111111111111111111111111111',
          voteKeysBundle: null,
        }
      },
    },
    voteStore: createVoteStore({
      enqueueVoteIntent: async (input) => {
        calls.push('enqueue')
        queuedPayload = input.payload
        return {
          kind: 'queued',
          receipt: {
            id: '11111111-1111-1111-1111-111111111111',
            relayerTxId: '33333333-3333-3333-3333-333333333333',
            portalElectionId: input.portalElectionId,
            nullifier: input.nullifier,
            acceptedAt: '2026-04-19T12:00:00.000Z',
            txHash: null,
          },
        }
      },
    }),
    receiptService: new ReceiptService('unit-test-signing-key'),
    validatePayload: () => PAYLOAD,
    prepareSubmission: async () => {
      calls.push('prepare')
      return CONTRACT_CALL
    },
  })

  const result = await castVote.execute(PAYLOAD)

  assert.equal(result.receiptId, '11111111-1111-1111-1111-111111111111')
  assert.equal(result.txHash, null)
  assert.equal(result.portalElectionId, PAYLOAD.portalElectionId)
  assert.equal(result.nullifier, PAYLOAD.nullifier)
  assert.equal(result.signature.algorithm, 'HMAC-SHA256')
  assert.deepEqual(calls, ['resolve', 'prepare', 'enqueue'])
  assert.deepEqual(queuedPayload, {
    electionAddress: '0x1111111111111111111111111111111111111111',
    contractCall: CONTRACT_CALL,
  })
})

test('returns the existing signed receipt for idempotent nullifier retries', async () => {
  const castVote = new CastVote({
    electionResolver: {
      resolve: async () => {
        throw new Error('duplicate retry must not resolve or prepare again')
      },
    },
    voteStore: createVoteStore({
      findVoteIntentReceipt: async () => ({
        id: '22222222-2222-2222-2222-222222222222',
        relayerTxId: '44444444-4444-4444-4444-444444444444',
        portalElectionId: PAYLOAD.portalElectionId,
        nullifier: PAYLOAD.nullifier,
        acceptedAt: '2026-04-19T12:00:00.000Z',
        txHash: '0xabc123',
      }),
      enqueueVoteIntent: async () => {
        throw new Error('duplicate retry must not enqueue')
      },
    }),
    receiptService: new ReceiptService('unit-test-signing-key'),
    validatePayload: () => PAYLOAD,
    prepareSubmission: async () => {
      throw new Error('duplicate retry must not prepare')
    },
  })

  const result = await castVote.execute(PAYLOAD)

  assert.equal(result.receiptId, '22222222-2222-2222-2222-222222222222')
  assert.equal(result.txHash, '0xabc123')
  assert.equal(result.acceptedAt, '2026-04-19T12:00:00.000Z')
})

test('rejects new vote intents when backend election state is not VOTING', async () => {
  const castVote = new CastVote({
    electionResolver: {
      resolve: async () => ({
        portalElectionId: PAYLOAD.portalElectionId,
        state: 'TALLYING',
        chainRef: 'premium-test',
        chainId: 1337,
        tier: 'premium' as const,
        electionAddress: '0x1111111111111111111111111111111111111111',
        voteKeysBundle: null,
      }),
    },
    voteStore: createVoteStore({
      enqueueVoteIntent: async () => {
        throw new Error('closed election must not enqueue')
      },
    }),
    receiptService: new ReceiptService('unit-test-signing-key'),
    validatePayload: () => PAYLOAD,
    prepareSubmission: async () => CONTRACT_CALL,
  })

  await assert.rejects(() => castVote.execute(PAYLOAD), /not accepting votes/)
})

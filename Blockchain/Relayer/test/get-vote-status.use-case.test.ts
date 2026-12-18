import assert from 'node:assert/strict'
import test from 'node:test'
import { InvalidReceiptError, VoteStatusNotFoundError } from '../src/domain/errors.js'
import { ReceiptService } from '../src/services/receipt.service.js'
import type { VoteIntentStore } from '../src/services/vote-intent-store.service.js'
import { GetVoteStatus } from '../src/use-cases/get-vote-status.js'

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
    enqueueVoteIntent: async () => {
      throw new Error('unreachable')
    },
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

test('returns the stored vote status for a valid signed receipt', async () => {
  const receiptService = new ReceiptService('unit-test-signing-key')
  const receipt = receiptService.build({
    receiptId: '11111111-1111-1111-1111-111111111111',
    txHash: null,
    acceptedAt: '2026-04-19T12:00:00.000Z',
    portalElectionId: 'aaaaaaaa-0000-0000-0000-000000000001',
    nullifier: '0x02',
  })

  const getVoteStatus = new GetVoteStatus({
    receiptService,
    voteStore: createVoteStore({
      readVoteStatus: async () => ({
        receiptId: receipt.receiptId,
        txHash: '0xabc123',
        acceptedAt: receipt.acceptedAt,
        portalElectionId: receipt.portalElectionId,
        nullifier: receipt.nullifier,
        status: 'confirmed',
        blockNumber: 99,
        error: null,
      }),
    }),
  })

  const result = await getVoteStatus.execute(receipt)
  assert.deepEqual(result, {
    receiptId: receipt.receiptId,
    txHash: '0xabc123',
    acceptedAt: receipt.acceptedAt,
    portalElectionId: receipt.portalElectionId,
    nullifier: receipt.nullifier,
    status: 'confirmed',
    blockNumber: 99,
    error: null,
  })
})

test('rejects tampered signed receipts', async () => {
  const receiptService = new ReceiptService('unit-test-signing-key')
  const receipt = receiptService.build({
    receiptId: '11111111-1111-1111-1111-111111111111',
    acceptedAt: '2026-04-19T12:00:00.000Z',
    portalElectionId: 'aaaaaaaa-0000-0000-0000-000000000001',
    nullifier: '0x02',
  })

  const getVoteStatus = new GetVoteStatus({
    receiptService,
    voteStore: createVoteStore(),
  })

  await assert.rejects(
    () => getVoteStatus.execute({ ...receipt, receiptId: '22222222-2222-2222-2222-222222222222' }),
    (error: unknown) => {
      assert.ok(error instanceof InvalidReceiptError)
      return true
    },
  )
})

test('returns a not-found error when the signed receipt is valid but unknown', async () => {
  const receiptService = new ReceiptService('unit-test-signing-key')
  const receipt = receiptService.build({
    receiptId: '11111111-1111-1111-1111-111111111111',
    acceptedAt: '2026-04-19T12:00:00.000Z',
    portalElectionId: 'aaaaaaaa-0000-0000-0000-000000000001',
    nullifier: '0x02',
  })

  const getVoteStatus = new GetVoteStatus({
    receiptService,
    voteStore: createVoteStore(),
  })

  await assert.rejects(
    () => getVoteStatus.execute(receipt),
    (error: unknown) => {
      assert.ok(error instanceof VoteStatusNotFoundError)
      return true
    },
  )
})

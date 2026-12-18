import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MAX_CANDIDATES } from '../../../Shared/crypto/protocol.js'

const OPEN_TIME = new Date(Date.now() - 60 * 60 * 1000).toISOString()
const CLOSE_TIME = new Date(Date.now() + 60 * 60 * 1000).toISOString()
const MERKLE_ROOT = `0x${'aa'.repeat(32)}`
const PORTAL_ELECTION_ID = '11111111-1111-1111-1111-111111111111'
const PROTOCOL_ELECTION_ID = '0x0000000000000000000000000000000011111111111111111111111111111111'
const CACHED_MERKLE_PATH = {
  portalElectionId: PORTAL_ELECTION_ID,
  commitment: `0x${'bb'.repeat(32)}`,
  merkleRoot: MERKLE_ROOT,
  siblings: [],
  depth: 10,
}

const mocks = vi.hoisted(() => ({
  getElectionPublicBundle: vi.fn(),
  submitVote: vi.fn(),
  buildVoteSubmission: vi.fn(),
  fetchVoteKeysBundle: vi.fn(),
  loadCryptoCoreRuntime: vi.fn(),
  loadMerklePath: vi.fn(),
  loadIdentity: vi.fn(),
  saveReceipt: vi.fn(),
}))

vi.mock('../../src/clients/electionsClient', () => ({
  getElectionPublicBundle: mocks.getElectionPublicBundle,
}))

vi.mock('../../src/clients/relayerClient', () => ({
  submitVote: mocks.submitVote,
}))

vi.mock('crypto-core/web', () => ({
  buildVoteSubmission: mocks.buildVoteSubmission,
  fetchVoteKeysBundle: mocks.fetchVoteKeysBundle,
  loadCryptoCoreRuntime: mocks.loadCryptoCoreRuntime,
}))

vi.mock('../../src/lib/storage', () => ({
  loadMerklePath: mocks.loadMerklePath,
  loadIdentity: mocks.loadIdentity,
  saveReceipt: mocks.saveReceipt,
}))

import { castVote } from '../../src/use-cases/cast-vote'

describe('castVote', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('rejects voting attempts before the election reaches VOTING state', async () => {
    mocks.getElectionPublicBundle.mockResolvedValue({
      ok: true,
      value: {
        state: 'REGISTRATION',
        options: ['Alice', 'Bob'],
        candidateCount: MAX_CANDIDATES,
        merkleRoot: `0x${'11'.repeat(32)}`,
      },
    })

    const result = await castVote({
      portalElectionId: PORTAL_ELECTION_ID,
      selectedOption: 0,
      pin: '123456',
    })

    expect(result.ok).toBe(false)
    if (result.ok) {
      throw new Error('Expected castVote to fail')
    }

    expect(result.error.message).toBe('Voting is not open for this election yet.')
    expect(mocks.submitVote).not.toHaveBeenCalled()
  })

  it('rejects selecting a ballot option outside the published candidate list', async () => {
    mocks.getElectionPublicBundle.mockResolvedValue({
      ok: true,
        value: {
          state: 'VOTING',
          openTime: OPEN_TIME,
          closeTime: CLOSE_TIME,
          options: ['Alice', 'Bob'],
          candidateCount: MAX_CANDIDATES,
        merkleRoot: `0x${'11'.repeat(32)}`,
      },
    })

    const result = await castVote({
      portalElectionId: PORTAL_ELECTION_ID,
      selectedOption: 7,
      pin: '123456',
    })

    expect(result.ok).toBe(false)
    if (result.ok) {
      throw new Error('Expected castVote to fail')
    }

    expect(result.error.message).toBe('The selected option is not valid for this election.')
    expect(mocks.submitVote).not.toHaveBeenCalled()
  })

  it('submits a canonical encrypted vote packet after local verification succeeds', async () => {
    mocks.getElectionPublicBundle.mockResolvedValue({
      ok: true,
        value: {
          specVersion: '2',
          state: 'VOTING',
          portalElectionId: PORTAL_ELECTION_ID,
          openTime: OPEN_TIME,
          closeTime: CLOSE_TIME,
          merkleRoot: MERKLE_ROOT,
        options: ['Alice', 'Bob'],
        candidateCount: MAX_CANDIDATES,
        relayerUrl: 'https://relayer.example',
        artifactsConfig: {
          cryptoCore: {
            jsUrl: '/artifacts/crypto-core.js',
            jsHash: `0x${'22'.repeat(32)}`,
            wasmUrl: '/artifacts/crypto-core.wasm',
            wasmHash: `0x${'33'.repeat(32)}`,
          },
          voteKeysBundleUrl: 'https://portal.example/vote-keys.bundle',
          voteKeysBundleHash: `0x${'44'.repeat(32)}`,
        },
      },
    })
    mocks.loadMerklePath.mockResolvedValue({ ok: true, value: CACHED_MERKLE_PATH })
    mocks.loadIdentity.mockResolvedValue({ ok: true, value: new Uint8Array([5, 5, 5]) })
    mocks.fetchVoteKeysBundle.mockResolvedValue(new Uint8Array([7, 8, 9]))
    mocks.loadCryptoCoreRuntime.mockResolvedValue({
      Vote: {},
    })
    mocks.buildVoteSubmission.mockReturnValue({
      specVersion: '2',
      portalElectionId: PORTAL_ELECTION_ID,
      merkleRoot: `0x${'01'.repeat(32)}`,
      nullifier: `0x${'02'.repeat(32)}`,
      tallyPublicKey: `0x${'44'.repeat(64)}`,
      ciphertexts: [
        {
          R: { x: `0x${'10'.repeat(32)}`, y: `0x${'11'.repeat(32)}` },
          C: { x: `0x${'12'.repeat(32)}`, y: `0x${'13'.repeat(32)}` },
        },
        {
          R: { x: `0x${'20'.repeat(32)}`, y: `0x${'21'.repeat(32)}` },
          C: { x: `0x${'22'.repeat(32)}`, y: `0x${'23'.repeat(32)}` },
        },
      ],
      zkProof: `0x${'03'.repeat(64)}`,
    })
    mocks.submitVote.mockResolvedValue({
      ok: true,
      value: {
        receiptId: '11111111-1111-1111-1111-111111111111',
        txHash: null,
        acceptedAt: '2026-04-05T12:00:00.000Z',
        portalElectionId: PORTAL_ELECTION_ID,
        nullifier: `0x${'02'.repeat(32)}`,
        signature: { algorithm: 'HMAC-SHA256', value: '0xsig' },
      },
    })
    mocks.saveReceipt.mockResolvedValue({ ok: true, value: undefined })
    const progressEvents: string[] = []

    const result = await castVote({
      portalElectionId: PORTAL_ELECTION_ID,
      selectedOption: 1,
      pin: '123456',
      onProgress: (progress) => {
        progressEvents.push(progress.step)
      },
    })

    expect(mocks.submitVote).toHaveBeenCalledWith('https://relayer.example', {
      specVersion: '2',
      portalElectionId: PORTAL_ELECTION_ID,
      merkleRoot: `0x${'01'.repeat(32)}`,
      nullifier: `0x${'02'.repeat(32)}`,
      tallyPublicKey: `0x${'44'.repeat(64)}`,
      ciphertexts: [
        {
          R: { x: `0x${'10'.repeat(32)}`, y: `0x${'11'.repeat(32)}` },
          C: { x: `0x${'12'.repeat(32)}`, y: `0x${'13'.repeat(32)}` },
        },
        {
          R: { x: `0x${'20'.repeat(32)}`, y: `0x${'21'.repeat(32)}` },
          C: { x: `0x${'22'.repeat(32)}`, y: `0x${'23'.repeat(32)}` },
        },
      ],
      zkProof: `0x${'03'.repeat(64)}`,
    })
    expect(result.ok).toBe(true)
    if (!result.ok) {
      throw new Error('Expected castVote to succeed')
    }

    expect(result.value.portalElectionId).toBe(PORTAL_ELECTION_ID)
    expect(result.value.nullifier).toBe(`0x${'02'.repeat(32)}`)
    expect(result.value.merkleRoot).toBe(`0x${'01'.repeat(32)}`)
    expect(result.value.receiptId).toBe('11111111-1111-1111-1111-111111111111')
    expect(result.value.txHash).toBe(null)
    expect(result.value.acceptedAt).toBe('2026-04-05T12:00:00.000Z')
    expect(progressEvents).toEqual(['preparing', 'proving', 'verifying', 'submitting'])
    expect(mocks.saveReceipt).toHaveBeenCalledWith(expect.objectContaining({
      portalElectionId: PORTAL_ELECTION_ID,
      nullifier: `0x${'02'.repeat(32)}`,
      merkleRoot: `0x${'01'.repeat(32)}`,
      receiptId: '11111111-1111-1111-1111-111111111111',
      txHash: null,
    }))
    expect(mocks.buildVoteSubmission).toHaveBeenCalledWith(
      { Vote: {} },
      {
        sealedIdentity: new Uint8Array([5, 5, 5]),
        pin: '123456',
        protocolElectionId: PROTOCOL_ELECTION_ID,
        merklePath: CACHED_MERKLE_PATH,
        voteKeysBundle: new Uint8Array([7, 8, 9]),
        specVersion: '2',
        candidateCount: MAX_CANDIDATES,
        selectedOption: 1,
      },
    )
  })

  it('blocks relayer submission when local crypto-core verification fails', async () => {
    mocks.getElectionPublicBundle.mockResolvedValue({
      ok: true,
        value: {
          specVersion: '2',
          state: 'VOTING',
          portalElectionId: PORTAL_ELECTION_ID,
          openTime: OPEN_TIME,
          closeTime: CLOSE_TIME,
          merkleRoot: MERKLE_ROOT,
        options: ['Alice', 'Bob'],
        candidateCount: MAX_CANDIDATES,
        relayerUrl: 'https://relayer.example',
        artifactsConfig: {
          cryptoCore: {
            jsUrl: '/artifacts/crypto-core.js',
            jsHash: `0x${'22'.repeat(32)}`,
            wasmUrl: '/artifacts/crypto-core.wasm',
            wasmHash: `0x${'33'.repeat(32)}`,
          },
          voteKeysBundleUrl: 'https://portal.example/vote-keys.bundle',
          voteKeysBundleHash: `0x${'44'.repeat(32)}`,
        },
      },
    })
    mocks.loadMerklePath.mockResolvedValue({ ok: true, value: CACHED_MERKLE_PATH })
    mocks.loadIdentity.mockResolvedValue({ ok: true, value: new Uint8Array([5, 5, 5]) })
    mocks.fetchVoteKeysBundle.mockResolvedValue(new Uint8Array([7, 8, 9]))
    mocks.loadCryptoCoreRuntime.mockResolvedValue({
      Vote: {},
    })
    mocks.buildVoteSubmission.mockImplementation(() => {
      throw new Error('Local crypto-core verification failed for the generated vote packet.')
    })

    const result = await castVote({
      portalElectionId: PORTAL_ELECTION_ID,
      selectedOption: 1,
      pin: '123456',
    })

    expect(result.ok).toBe(false)
    if (result.ok) {
      throw new Error('Expected castVote to fail')
    }

    expect(result.error.message).toBe('Local crypto-core verification failed for the generated vote packet.')
    expect(mocks.submitVote).not.toHaveBeenCalled()
  })

  it('persists the authoritative acceptedAt returned by the relayer instead of stamping it locally', async () => {
    mocks.getElectionPublicBundle.mockResolvedValue({
      ok: true,
        value: {
          specVersion: '2',
          state: 'VOTING',
          portalElectionId: PORTAL_ELECTION_ID,
          openTime: OPEN_TIME,
          closeTime: CLOSE_TIME,
          merkleRoot: MERKLE_ROOT,
        options: ['Alice', 'Bob'],
        candidateCount: MAX_CANDIDATES,
        relayerUrl: 'https://relayer.example',
        artifactsConfig: {
          cryptoCore: {
            jsUrl: '/artifacts/crypto-core.js',
            jsHash: `0x${'22'.repeat(32)}`,
            wasmUrl: '/artifacts/crypto-core.wasm',
            wasmHash: `0x${'33'.repeat(32)}`,
          },
          voteKeysBundleUrl: 'https://portal.example/vote-keys.bundle',
          voteKeysBundleHash: `0x${'44'.repeat(32)}`,
        },
      },
    })
    mocks.loadMerklePath.mockResolvedValue({ ok: true, value: CACHED_MERKLE_PATH })
    mocks.loadIdentity.mockResolvedValue({ ok: true, value: new Uint8Array([5, 5, 5]) })
    mocks.fetchVoteKeysBundle.mockResolvedValue(new Uint8Array([7, 8, 9]))
    mocks.loadCryptoCoreRuntime.mockResolvedValue({ Vote: {} })
    mocks.buildVoteSubmission.mockReturnValue({
      specVersion: '2',
      portalElectionId: PORTAL_ELECTION_ID,
      merkleRoot: `0x${'01'.repeat(32)}`,
      nullifier: `0x${'02'.repeat(32)}`,
      tallyPublicKey: `0x${'44'.repeat(64)}`,
      ciphertexts: [
        { R: { x: `0x${'10'.repeat(32)}`, y: `0x${'11'.repeat(32)}` }, C: { x: `0x${'12'.repeat(32)}`, y: `0x${'13'.repeat(32)}` } },
        { R: { x: `0x${'20'.repeat(32)}`, y: `0x${'21'.repeat(32)}` }, C: { x: `0x${'22'.repeat(32)}`, y: `0x${'23'.repeat(32)}` } },
      ],
      zkProof: `0x${'03'.repeat(64)}`,
    })
    mocks.submitVote.mockResolvedValue({
      ok: true,
      value: {
        receiptId: '22222222-2222-2222-2222-222222222222',
        txHash: null,
        acceptedAt: '2030-01-02T03:04:05.678Z',
        portalElectionId: PORTAL_ELECTION_ID,
        nullifier: `0x${'02'.repeat(32)}`,
        signature: { algorithm: 'HMAC-SHA256', value: '0xsig' },
      },
    })
    mocks.saveReceipt.mockResolvedValue({ ok: true, value: undefined })

    const result = await castVote({ portalElectionId: PORTAL_ELECTION_ID, selectedOption: 0, pin: '123456' })

    expect(result.ok).toBe(true)
    if (!result.ok) {
      throw new Error('Expected castVote to succeed')
    }
    expect(result.value.acceptedAt).toBe('2030-01-02T03:04:05.678Z')
    expect(mocks.saveReceipt).toHaveBeenCalledWith(expect.objectContaining({
      acceptedAt: '2030-01-02T03:04:05.678Z',
    }))
  })
})

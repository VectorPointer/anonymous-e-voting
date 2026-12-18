import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  getElectionPublicBundle: vi.fn(),
  fetchVerifiedJson: vi.fn(),
  loadCryptoCoreRuntime: vi.fn(),
  buildMerklePath: vi.fn(),
  loadCommitment: vi.fn(),
  saveMerklePath: vi.fn(),
}))

vi.mock('../../src/clients/electionsClient', () => ({
  getElectionPublicBundle: mocks.getElectionPublicBundle,
}))

vi.mock('crypto-core/web', () => ({
  fetchVerifiedJson: mocks.fetchVerifiedJson,
  loadCryptoCoreRuntime: mocks.loadCryptoCoreRuntime,
  buildMerklePath: mocks.buildMerklePath,
}))

vi.mock('../../src/lib/storage', () => ({
  loadCommitment: mocks.loadCommitment,
  saveMerklePath: mocks.saveMerklePath,
}))

import { fetchMerklePath } from '../../src/use-cases/fetch-merkle-path'

describe('fetchMerklePath', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('reconstructs and caches the Merkle path locally from the published snapshot', async () => {
    mocks.getElectionPublicBundle.mockResolvedValue({
      ok: true,
      value: {
        portalElectionId: 'portal-election-1',
        specVersion: '2',
        merkleTreeDepth: 2,
        merkleRoot: `0x${'dd'.repeat(32)}`,
        snapshotHash: `0x${'ee'.repeat(32)}`,
        snapshotUrl: 'https://ca.example/snapshot.json',
        artifactsConfig: {
          cryptoCore: {
            jsUrl: '/artifacts/crypto-core.js',
            jsHash: `0x${'22'.repeat(32)}`,
            wasmUrl: '/artifacts/crypto-core.wasm',
            wasmHash: `0x${'33'.repeat(32)}`,
          },
        },
      },
    })
    mocks.loadCommitment.mockResolvedValue({ ok: true, value: `0x${'aa'.repeat(32)}` })
    mocks.fetchVerifiedJson.mockResolvedValue({
      portalElectionId: 'portal-election-1',
      protocolElectionId: `0x${'11'.repeat(32)}`,
      specVersion: '2',
      merkleTreeDepth: 2,
      commitmentCount: 2,
      commitments: [
        `0x${'bb'.repeat(32)}`,
        `0x${'aa'.repeat(32)}`,
      ],
    })
    mocks.loadCryptoCoreRuntime.mockResolvedValue({ Census: {} })
    mocks.buildMerklePath.mockReturnValue({
      portalElectionId: 'portal-election-1',
      commitment: `0x${'aa'.repeat(32)}`,
      merkleRoot: `0x${'dd'.repeat(32)}`,
      siblings: [
        { hash: `0x${'01'.repeat(32)}`, position: 'left' },
        { hash: `0x${'02'.repeat(32)}`, position: 'right' },
      ],
      depth: 2,
    })
    mocks.saveMerklePath.mockResolvedValue({ ok: true, value: undefined })

    const result = await fetchMerklePath('portal-election-1')

    expect(result).toEqual({
      ok: true,
      value: {
        portalElectionId: 'portal-election-1',
        commitment: `0x${'aa'.repeat(32)}`,
        merkleRoot: `0x${'dd'.repeat(32)}`,
        siblings: [
          { hash: `0x${'01'.repeat(32)}`, position: 'left' },
          { hash: `0x${'02'.repeat(32)}`, position: 'right' },
        ],
        depth: 2,
      },
    })
    expect(mocks.buildMerklePath).toHaveBeenCalledWith(
      { Census: {} },
      {
        snapshot: {
          portalElectionId: 'portal-election-1',
          protocolElectionId: `0x${'11'.repeat(32)}`,
          specVersion: '2',
          merkleTreeDepth: 2,
          commitmentCount: 2,
          commitments: [
            `0x${'bb'.repeat(32)}`,
            `0x${'aa'.repeat(32)}`,
          ],
        },
        expectedRoot: `0x${'dd'.repeat(32)}`,
        commitment: `0x${'aa'.repeat(32)}`,
        portalElectionId: 'portal-election-1',
      },
    )
    expect(mocks.saveMerklePath).toHaveBeenCalledWith({
      portalElectionId: 'portal-election-1',
      commitment: `0x${'aa'.repeat(32)}`,
      merkleRoot: `0x${'dd'.repeat(32)}`,
      siblings: [
        { hash: `0x${'01'.repeat(32)}`, position: 'left' },
        { hash: `0x${'02'.repeat(32)}`, position: 'right' },
      ],
      depth: 2,
    })
  })

  it('fails when the browser commitment is not present in the published snapshot', async () => {
    mocks.getElectionPublicBundle.mockResolvedValue({
      ok: true,
      value: {
        portalElectionId: 'portal-election-1',
        specVersion: '2',
        merkleTreeDepth: 2,
        merkleRoot: `0x${'dd'.repeat(32)}`,
        snapshotHash: `0x${'ee'.repeat(32)}`,
        snapshotUrl: 'https://ca.example/snapshot.json',
        artifactsConfig: {
          cryptoCore: {
            jsUrl: '/artifacts/crypto-core.js',
            jsHash: `0x${'22'.repeat(32)}`,
            wasmUrl: '/artifacts/crypto-core.wasm',
            wasmHash: `0x${'33'.repeat(32)}`,
          },
        },
      },
    })
    mocks.loadCommitment.mockResolvedValue({ ok: true, value: `0x${'aa'.repeat(32)}` })
    mocks.fetchVerifiedJson.mockResolvedValue({
      portalElectionId: 'portal-election-1',
      protocolElectionId: `0x${'11'.repeat(32)}`,
      specVersion: '2',
      merkleTreeDepth: 2,
      commitmentCount: 1,
      commitments: [`0x${'bb'.repeat(32)}`],
    })
    mocks.loadCryptoCoreRuntime.mockResolvedValue({ Census: {} })
    mocks.buildMerklePath.mockImplementation(() => {
      throw new Error('commitment not found in frozen census snapshot')
    })

    const result = await fetchMerklePath('portal-election-1')

    expect(result.ok).toBe(false)
    if (result.ok) {
      throw new Error('Expected fetchMerklePath to fail')
    }

    expect(result.error.message).toBe('This browser commitment is not present in the published frozen census snapshot.')
  })

  it('fails when the snapshot metadata does not match the public bundle contract', async () => {
    mocks.getElectionPublicBundle.mockResolvedValue({
      ok: true,
      value: {
        portalElectionId: 'portal-election-1',
        specVersion: '2',
        merkleTreeDepth: 2,
        merkleRoot: `0x${'dd'.repeat(32)}`,
        snapshotHash: `0x${'ee'.repeat(32)}`,
        snapshotUrl: 'https://ca.example/snapshot.json',
        artifactsConfig: {
          cryptoCore: {
            jsUrl: '/artifacts/crypto-core.js',
            jsHash: `0x${'22'.repeat(32)}`,
            wasmUrl: '/artifacts/crypto-core.wasm',
            wasmHash: `0x${'33'.repeat(32)}`,
          },
        },
      },
    })
    mocks.loadCommitment.mockResolvedValue({ ok: true, value: `0x${'aa'.repeat(32)}` })
    mocks.fetchVerifiedJson.mockResolvedValue({
      portalElectionId: 'portal-election-2',
      protocolElectionId: `0x${'11'.repeat(32)}`,
      specVersion: '2',
      merkleTreeDepth: 2,
      commitmentCount: 1,
      commitments: [`0x${'aa'.repeat(32)}`],
    })

    const result = await fetchMerklePath('portal-election-1')

    expect(result.ok).toBe(false)
    if (result.ok) {
      throw new Error('Expected fetchMerklePath to fail')
    }

    expect(result.error.message).toBe('Frozen census snapshot does not belong to this portal election')
  })
})

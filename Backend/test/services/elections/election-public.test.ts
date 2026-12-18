import { describe, expect, it, vi } from 'vitest'
import {
  FIXED_MERKLE_TREE_CAPACITY,
  FIXED_MERKLE_TREE_DEPTH,
  MAX_CANDIDATES,
} from '../../../../Shared/crypto/protocol.js'

vi.mock('../../../src/config/env.js', () => ({
  env: {
    PUBLIC_BASE_URL: 'https://portal.example',
    PORT: 3000,
    CA_BASE_URL: 'https://ca-internal.example',
    CA_PUBLIC_URL: 'https://ca.example',
    BUNDLE_SIGNING_PRIVATE_KEY: undefined,
  },
}))

import { buildElectionPublicBundle } from '../../../src/services/elections/election-public.js'

describe('buildElectionPublicBundle', () => {
  it('publishes a deterministic bundle keyed by portalElectionId with the frozen snapshot URL', () => {
    const election = {
      id: 'portal-election-1',
      title: 'Senate election',
      options: ['Alice', 'Bob'],
      state: 'REGISTRATION',
      openTime: new Date('2026-03-28T10:00:00.000Z'),
      closeTime: new Date('2026-03-28T18:00:00.000Z'),
      merkleRoot: `0x${'22'.repeat(32)}`,
      snapshotHash: `0x${'33'.repeat(32)}`,
    }

    const artifactsConfig = {
      status: 'ready',
      specVersion: '2',
      candidateCount: MAX_CANDIDATES,
      merkleTreeDepth: FIXED_MERKLE_TREE_DEPTH,
      merkleTreeCapacity: FIXED_MERKLE_TREE_CAPACITY,
      votesPerVoter: 1,
      voteKeysBundleUrl: '/artifacts/vote-keys.bundle',
      voteKeysBundleHash: `0x${'44'.repeat(32)}`,
      cryptoCore: {
        jsUrl: '/artifacts/crypto-core.js',
        jsHash: `0x${'55'.repeat(32)}`,
        wasmUrl: '/artifacts/crypto-core.wasm',
        wasmHash: `0x${'66'.repeat(32)}`,
      },
      relayerUrl: 'https://relayer.example',
      bundleVersion: 'bundle-v1',
      tallyPublicKey: 'pk-1',
      preparedAt: '2026-03-28T09:00:00.000Z',
      buildError: null,
      specId: 'spec-2',
      artifactIntegrity: {
        voteKeysCandidateCount: MAX_CANDIDATES,
        verifierPublicInputCount: 43,
      },
    }

    const onChainState = {
      chainRef: 'premium-test',
      chainId: '31337',
      electionContract: `0x${'11'.repeat(20)}`,
      verifierContract: `0x${'22'.repeat(20)}`,
      snapshotAnchor: {
        electionContract: `0x${'11'.repeat(20)}`,
        verifierContract: `0x${'22'.repeat(20)}`,
        chainId: '31337',
        merkleRoot: election.merkleRoot,
        snapshotHash: election.snapshotHash,
        blockNumber: 10,
        blockHash: `0x${'77'.repeat(32)}`,
        txHash: `0x${'88'.repeat(32)}`,
        verifiedAt: '2026-03-28T09:30:00.000Z',
      },
      deployment: {
        blockNumber: 10,
        blockHash: `0x${'77'.repeat(32)}`,
        txHash: `0x${'88'.repeat(32)}`,
        deployer: `0x${'99'.repeat(20)}`,
        verifierKind: 'generated',
        deployedAt: '2026-03-28T09:30:00.000Z',
      },
      importedAt: '2026-03-28T09:31:00.000Z',
      importedBy: 'test',
    }

    const firstBundle = buildElectionPublicBundle(election as never, artifactsConfig as never, onChainState as never)
    const secondBundle = buildElectionPublicBundle(election as never, artifactsConfig as never, onChainState as never)

    expect(firstBundle.portalElectionId).toBe(election.id)
    expect(firstBundle.snapshotUrl).toBe(
      'https://ca.example/artifacts/elections/portal-election-1/census/frozen-census.snapshot.json',
    )
    expect(firstBundle.artifactsConfig.voteKeysBundleUrl).toBe('https://portal.example/artifacts/vote-keys.bundle')
    expect(firstBundle.artifactsConfig.relayerUrl).toBe('https://relayer.example')
    expect((firstBundle.artifactsConfig as Record<string, unknown>).artifactIntegrity).toEqual({
      voteKeysCandidateCount: MAX_CANDIDATES,
      verifierPublicInputCount: 43,
    })
    expect(firstBundle.bundleHash).toBe(secondBundle.bundleHash)
    expect(firstBundle.bundleSignatureEd25519).toBeNull()
  })

  it.todo('can enforce signed public bundles in hardened deployments')
})

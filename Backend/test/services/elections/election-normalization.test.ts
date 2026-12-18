import { describe, expect, it } from 'vitest'
import {
  FIXED_MERKLE_TREE_CAPACITY,
  FIXED_MERKLE_TREE_DEPTH,
  FIXED_VOTES_PER_VOTER,
  MAX_CANDIDATES,
} from '../../../../Shared/crypto/protocol.js'
import {
  normalizeImportedTallyResult,
  normalizeOptions,
  normalizeReadyArtifactsConfig,
} from '../../../src/services/elections/election-normalization.js'
import { buildTallyResult } from '../../../../Shared/crypto/tally-contracts.js'

describe('election-normalization', () => {
  it('trims options and rejects case-insensitive duplicates', () => {
    expect(normalizeOptions(['  Alice ', 'Bob  '])).toEqual(['Alice', 'Bob'])

    expect(() => normalizeOptions(['Alice', 'alice'])).toThrowError('Each option must be unique. Repeated: alice')
  })

  it('rejects elections that exceed the fixed MAX_CANDIDATES', () => {
    expect(() => normalizeOptions(Array.from({ length: MAX_CANDIDATES + 1 }, (_, index) => `Option ${index + 1}`)))
      .toThrowError(`At most ${MAX_CANDIDATES} options are supported by the fixed cryptographic ballot`)
  })

  it('normalizes ready crypto artifact URLs and hashes', () => {
    const result = normalizeReadyArtifactsConfig({
      status: 'ready',
      specVersion: '2',
      candidateCount: MAX_CANDIDATES,
      merkleTreeDepth: FIXED_MERKLE_TREE_DEPTH,
      merkleTreeCapacity: FIXED_MERKLE_TREE_CAPACITY,
      votesPerVoter: FIXED_VOTES_PER_VOTER,
      voteKeysBundleUrl: '/artifacts/vote-keys.bundle',
      voteKeysBundleHash: `0x${'AA'.repeat(32)}`,
      cryptoCore: {
        jsUrl: '/artifacts/crypto-core.js',
        jsHash: `0x${'BB'.repeat(32)}`,
        wasmUrl: 'https://cdn.example/crypto-core.wasm',
        wasmHash: `0x${'CC'.repeat(32)}`,
      },
      relayerUrl: '/relayer',
      bundleVersion: 'bundle-v1',
      tallyPublicKey: 'pk-1',
      preparedAt: '2026-03-28T12:00:00.000Z',
      buildError: null,
      specId: 'spec-2',
      artifactIntegrity: {
        voteKeysCandidateCount: MAX_CANDIDATES,
        verifierPublicInputCount: 5 + 4 * MAX_CANDIDATES,
      },
    }, 2)

    expect(result).toEqual({
      status: 'ready',
      specVersion: '2',
      candidateCount: MAX_CANDIDATES,
      merkleTreeDepth: FIXED_MERKLE_TREE_DEPTH,
      merkleTreeCapacity: FIXED_MERKLE_TREE_CAPACITY,
      votesPerVoter: FIXED_VOTES_PER_VOTER,
      voteKeysBundleUrl: '/artifacts/vote-keys.bundle',
      voteKeysBundleHash: `0x${'aa'.repeat(32)}`,
      cryptoCore: {
        jsUrl: '/artifacts/crypto-core.js',
        jsHash: `0x${'bb'.repeat(32)}`,
        wasmUrl: 'https://cdn.example/crypto-core.wasm',
        wasmHash: `0x${'cc'.repeat(32)}`,
      },
      relayerUrl: '/relayer',
      bundleVersion: 'bundle-v1',
      tallyPublicKey: 'pk-1',
      preparedAt: '2026-03-28T12:00:00.000Z',
      buildError: null,
      specId: 'spec-2',
      artifactIntegrity: {
        voteKeysCandidateCount: MAX_CANDIDATES,
        verifierPublicInputCount: 5 + 4 * MAX_CANDIDATES,
      },
    })
  })

  it('rejects legacy on-chain fields inside persisted artifactsConfig', () => {
    expect(() => normalizeReadyArtifactsConfig({
      status: 'ready',
      specVersion: '2',
      candidateCount: MAX_CANDIDATES,
      merkleTreeDepth: FIXED_MERKLE_TREE_DEPTH,
      merkleTreeCapacity: FIXED_MERKLE_TREE_CAPACITY,
      votesPerVoter: FIXED_VOTES_PER_VOTER,
      voteKeysBundleUrl: '/artifacts/vote-keys.bundle',
      voteKeysBundleHash: `0x${'AA'.repeat(32)}`,
      cryptoCore: {
        jsUrl: '/artifacts/crypto-core.js',
        jsHash: `0x${'BB'.repeat(32)}`,
        wasmUrl: 'https://cdn.example/crypto-core.wasm',
        wasmHash: `0x${'CC'.repeat(32)}`,
      },
      electionContract: '0xelection',
      relayerUrl: '/relayer',
      bundleVersion: 'bundle-v1',
      preparedAt: '2026-03-28T12:00:00.000Z',
      buildError: null,
      specId: 'spec-2',
      artifactIntegrity: {
        voteKeysCandidateCount: MAX_CANDIDATES,
        verifierPublicInputCount: 5 + 4 * MAX_CANDIDATES,
      },
    } as never, 2)).toThrowError('artifactsConfig must not contain on-chain fields: electionContract')
  })

  it('normalizes imported tally results and verifies the canonical hash', () => {
    const completedAt = '2026-04-13T10:00:00.000Z'
    const canonical = buildTallyResult({
      protocolElectionId: `0x${'11'.repeat(32)}`,
      tallyId: 'localhost-tally-1',
      candidateCount: MAX_CANDIDATES,
      votes: [3n, 5n, 0n, 0n, 0n, 0n],
      threshold: 2,
      requiredTrustees: 2,
      participatingTrustees: 2,
      completedAt,
    })

    const result = normalizeImportedTallyResult({
      specVersion: '1',
      protocolElectionId: canonical.protocolElectionId,
      tallyId: canonical.tallyId,
      candidateCount: canonical.candidateCount,
      votes: canonical.votes.map((value) => value.toString()),
      threshold: canonical.threshold,
      requiredTrustees: canonical.requiredTrustees,
      participatingTrustees: canonical.participatingTrustees,
      completedAt,
      resultHash: canonical.resultHash,
    })

    expect(result.votes).toEqual([3n, 5n, 0n, 0n, 0n, 0n])
    expect(result.votesAsNumbers).toEqual([3, 5, 0, 0, 0, 0])
    expect(result.totalVotes).toBe(8n)
    expect(result.completedAt).toBe(completedAt)
  })

  it('rejects imported tally results with a tampered hash', () => {
    expect(() => normalizeImportedTallyResult({
      specVersion: '1',
      protocolElectionId: `0x${'22'.repeat(32)}`,
      tallyId: 'localhost-tally-2',
      candidateCount: MAX_CANDIDATES,
      votes: ['1', '2', '0', '0', '0', '0'],
      threshold: 2,
      requiredTrustees: 2,
      participatingTrustees: 2,
      completedAt: '2026-04-13T10:00:00.000Z',
      resultHash: `0x${'ff'.repeat(32)}`,
    })).toThrowError('Tally result hash does not match the canonical tally contents')
  })

  it('rejects imported tally results with non-standard candidateCount', () => {
    expect(() => normalizeImportedTallyResult({
      specVersion: '1',
      protocolElectionId: `0x${'33'.repeat(32)}`,
      tallyId: 'localhost-tally-3',
      candidateCount: 2,
      votes: ['1', '2'],
      threshold: 2,
      requiredTrustees: 2,
      participatingTrustees: 2,
      completedAt: '2026-04-13T10:00:00.000Z',
      resultHash: `0x${'aa'.repeat(32)}`,
    })).toThrowError(`tallyResult.candidateCount must equal the protocol fixed MAX_CANDIDATES (${MAX_CANDIDATES}), got 2`)
  })
})

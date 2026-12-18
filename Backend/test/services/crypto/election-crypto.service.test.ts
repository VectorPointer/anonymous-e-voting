import { describe, expect, it, vi } from 'vitest'
import {
  FIXED_MERKLE_TREE_CAPACITY,
  FIXED_MERKLE_TREE_DEPTH,
  MAX_CANDIDATES,
} from '../../../../Shared/crypto/protocol.js'
import { expectedGroth16PublicInputCount } from '../../../../Shared/crypto/zk-artifacts.js'
import { PROTOCOL_SPEC_VERSION } from '../../../src/types/index.js'

vi.mock('../../../src/config/env.js', () => ({
  env: {
    CHAIN_ID: '31337',
    RELAYER_PUBLIC_URL: '/relayer',
  },
}))

vi.mock('../../../src/services/crypto/crypto-build.service.js', () => ({
  encodeHex: vi.fn(),
  loadPrebuiltCryptoCoreNodeModule: vi.fn(),
  publishedArtifactExists: vi.fn().mockResolvedValue(true),
  publishFile: vi.fn(),
  resolveFixedCryptoSpecId: vi.fn().mockResolvedValue('spec-2'),
  resolvePrebuiltCryptoCoreWebDir: vi.fn().mockReturnValue('/prebuilt/web'),
  splitKeypairBytes: vi.fn(),
  writePublishedFile: vi.fn(),
}))

import { canReusePreparedArtifacts, electionCryptoService } from '../../../src/services/crypto/election-crypto.service.js'

describe('electionCryptoService reuse rules', () => {
  const readyArtifacts = {
    status: 'ready',
    specVersion: PROTOCOL_SPEC_VERSION,
    candidateCount: MAX_CANDIDATES,
    merkleTreeDepth: FIXED_MERKLE_TREE_DEPTH,
    merkleTreeCapacity: FIXED_MERKLE_TREE_CAPACITY,
    votesPerVoter: 1,
    voteKeysBundleUrl: '/vote-keys.bundle',
    voteKeysBundleHash: `0x${'11'.repeat(32)}`,
    cryptoCore: {
      jsUrl: '/crypto-core.js',
      jsHash: `0x${'22'.repeat(32)}`,
      wasmUrl: '/crypto-core.wasm',
      wasmHash: `0x${'33'.repeat(32)}`,
    },
    relayerUrl: '/relayer',
    bundleVersion: 'crypto-core:spec-2',
      tallyPublicKey: `0x${'44'.repeat(64)}`,
      preparedAt: '2026-04-03T00:00:00.000Z',
      buildError: null,
      specId: 'spec-2',
      artifactIntegrity: {
        voteKeysCandidateCount: MAX_CANDIDATES,
        verifierPublicInputCount: expectedGroth16PublicInputCount(MAX_CANDIDATES),
      },
    } as const

  it('reuses ready artifacts only when the imported tallyPublicKey matches', async () => {
    await expect(canReusePreparedArtifacts(readyArtifacts, 2, readyArtifacts.tallyPublicKey)).resolves.toBe(true)
    await expect(
      canReusePreparedArtifacts(
        readyArtifacts,
        2,
        `0x${readyArtifacts.tallyPublicKey.slice(2).toUpperCase()}`,
      ),
    ).resolves.toBe(true)
    await expect(canReusePreparedArtifacts(readyArtifacts, 2, `0x${'55'.repeat(64)}`)).resolves.toBe(false)
  })

  it('propagates the imported tallyPublicKey to pending artifact state', () => {
    const pending = electionCryptoService.pending({
      portalElectionId: 'election-1',
      options: ['Alice', 'Bob'],
      currentArtifactsConfig: null,
      tallyPublicKey: readyArtifacts.tallyPublicKey,
    })

    expect(pending.status).toBe('pending')
    expect(pending.tallyPublicKey).toBe(readyArtifacts.tallyPublicKey)
  })

  it('does not reuse ready artifacts that lack current integrity metadata', async () => {
    const legacyArtifacts = {
      ...readyArtifacts,
      artifactIntegrity: null,
    }

    await expect(canReusePreparedArtifacts(legacyArtifacts, 2, readyArtifacts.tallyPublicKey)).resolves.toBe(false)
  })
})

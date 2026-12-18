import { normalizeHex } from '../../../../Shared/crypto/hex.js'
import {
  buildGroth16ArtifactIntegrity,
  expectedGroth16PublicInputCount,
} from '../../../../Shared/crypto/zk-artifacts.js'
import {
  FIXED_MERKLE_TREE_CAPACITY,
  FIXED_MERKLE_TREE_DEPTH,
  FIXED_VOTES_PER_VOTER,
  MAX_CANDIDATES,
} from '../../../../Shared/crypto/protocol.js'
import { env } from '../../config/env.js'
import type { ElectionArtifactsConfig } from '../../types/index.js'
import {
  publishedArtifactExists,
  publishFile,
  resolveFixedCryptoSpecId,
  resolvePrebuiltCryptoCoreWebDir,
  runVoteSetupWorker,
  writePublishedFile,
} from './crypto-build.service.js'
import { PROTOCOL_SPEC_VERSION } from '../../types/index.js'

function normalizeOptionalTallyPublicKey(value: string | null | undefined): string | null {
  if (!value) {
    return null
  }

  return normalizeHex(value, 'tallyPublicKey')
}

export interface ElectionCryptoContext {
  portalElectionId: string
  options: string[]
  currentArtifactsConfig: ElectionArtifactsConfig | null
  /** Hex-encoded tally public key from DKG ceremony (e.g. '0x04ab...'). When provided, skips internal key generation. */
  tallyPublicKey?: string | null
}

export async function canReusePreparedArtifacts(
  currentArtifactsConfig: ElectionArtifactsConfig | null,
  optionCount: number,
  tallyPublicKey?: string | null,
): Promise<boolean> {
  if (!currentArtifactsConfig || currentArtifactsConfig.status !== 'ready') {
    return false
  }

  if (optionCount > MAX_CANDIDATES) {
    return false
  }

  const expectedSpecId = await resolveFixedCryptoSpecId()

  const expectedTallyPublicKey = normalizeOptionalTallyPublicKey(tallyPublicKey)
  const currentTallyPublicKey = normalizeOptionalTallyPublicKey(currentArtifactsConfig.tallyPublicKey)
  const expectedVerifierPublicInputCount = expectedGroth16PublicInputCount(MAX_CANDIDATES)
  if (
    !currentArtifactsConfig.voteKeysBundleUrl
    || !currentArtifactsConfig.cryptoCore.jsUrl
    || !currentArtifactsConfig.cryptoCore.wasmUrl
  ) {
    return false
  }

  const requiredArtifactsPresent = await Promise.all([
    publishedArtifactExists(currentArtifactsConfig.voteKeysBundleUrl),
    publishedArtifactExists(currentArtifactsConfig.cryptoCore.jsUrl),
    publishedArtifactExists(currentArtifactsConfig.cryptoCore.wasmUrl),
  ])

    return currentArtifactsConfig.specVersion === PROTOCOL_SPEC_VERSION
    && currentArtifactsConfig.candidateCount === MAX_CANDIDATES
    && currentArtifactsConfig.votesPerVoter === FIXED_VOTES_PER_VOTER
    && currentArtifactsConfig.merkleTreeDepth === FIXED_MERKLE_TREE_DEPTH
    && currentArtifactsConfig.specId === expectedSpecId
    && currentArtifactsConfig.artifactIntegrity?.voteKeysCandidateCount === MAX_CANDIDATES
    && currentArtifactsConfig.artifactIntegrity?.verifierPublicInputCount === expectedVerifierPublicInputCount
    && (expectedTallyPublicKey === null || currentTallyPublicKey === expectedTallyPublicKey)
    && requiredArtifactsPresent.every(Boolean)
}

export async function publishedArtifactsExistOnDisk(
  currentArtifactsConfig: ElectionArtifactsConfig | null,
): Promise<boolean> {
  if (!currentArtifactsConfig || currentArtifactsConfig.status !== 'ready') {
    return false
  }

  const { voteKeysBundleUrl, cryptoCore } = currentArtifactsConfig
  if (!voteKeysBundleUrl || !cryptoCore.jsUrl || !cryptoCore.wasmUrl) {
    return false
  }

  const results = await Promise.all([
    publishedArtifactExists(voteKeysBundleUrl),
    publishedArtifactExists(cryptoCore.jsUrl),
    publishedArtifactExists(cryptoCore.wasmUrl),
  ])
  return results.every(Boolean)
}

export class ElectionCryptoService {
  pending(context: ElectionCryptoContext): ElectionArtifactsConfig {
    return {
      status: 'pending',
      specVersion: PROTOCOL_SPEC_VERSION,
      candidateCount: MAX_CANDIDATES,
      merkleTreeDepth: FIXED_MERKLE_TREE_DEPTH,
      merkleTreeCapacity: FIXED_MERKLE_TREE_CAPACITY,
      votesPerVoter: FIXED_VOTES_PER_VOTER,
      voteKeysBundleUrl: null,
      voteKeysBundleHash: null,
      cryptoCore: {
        jsUrl: null,
        jsHash: null,
        wasmUrl: null,
        wasmHash: null,
      },
      relayerUrl: null,
      bundleVersion: null,
      tallyPublicKey: normalizeOptionalTallyPublicKey(context.tallyPublicKey),
      preparedAt: null,
      buildError: null,
      specId: null,
      artifactIntegrity: null,
    }
  }

  async prepare(context: ElectionCryptoContext): Promise<ElectionArtifactsConfig> {
    const optionCount = context.options.length

    if (optionCount > MAX_CANDIDATES) {
      throw new Error(`Election options exceed fixed MAX_CANDIDATES (${MAX_CANDIDATES})`)
    }

    if (context.currentArtifactsConfig && await canReusePreparedArtifacts(
      context.currentArtifactsConfig,
      optionCount,
      context.tallyPublicKey,
    )) {
      return context.currentArtifactsConfig
    }

    const specId = await resolveFixedCryptoSpecId()
    const prebuiltWebDir = resolvePrebuiltCryptoCoreWebDir()

    // Resolve public key hex to pass to the worker (undefined → worker generates a fresh keypair)
    const inputPublicKeyHex = context.tallyPublicKey
      ? normalizeOptionalTallyPublicKey(context.tallyPublicKey)!.slice(2)
      : undefined

    // Run heavy WASM operations in a worker thread to avoid blocking the event loop
    const { voteKeysBundle, verifierSource, tallyPublicKeyHex } = await runVoteSetupWorker(inputPublicKeyHex)

    const artifactIntegrity = buildGroth16ArtifactIntegrity({
      candidateCount: MAX_CANDIDATES,
      voteKeysBundle,
      verifierSource,
    })

    const cryptoCoreJs = await publishFile(
      `${prebuiltWebDir}/crypto_core.js`,
      ['elections', context.portalElectionId, 'crypto-core', 'crypto_core.js'],
    )
    const cryptoCoreWasm = await publishFile(
      `${prebuiltWebDir}/crypto_core_bg.wasm`,
      ['elections', context.portalElectionId, 'crypto-core', 'crypto_core_bg.wasm'],
    )

    const voteKeysArtifact = await writePublishedFile(
      voteKeysBundle,
      ['elections', context.portalElectionId, 'crypto-core', 'vote-keys.bundle'],
    )
    await writePublishedFile(
      verifierSource,
      ['elections', context.portalElectionId, 'crypto-core', 'Verifier.sol'],
    )

    return {
      status: 'ready',
      specVersion: PROTOCOL_SPEC_VERSION,
      candidateCount: MAX_CANDIDATES,
      merkleTreeDepth: FIXED_MERKLE_TREE_DEPTH,
      merkleTreeCapacity: FIXED_MERKLE_TREE_CAPACITY,
      votesPerVoter: FIXED_VOTES_PER_VOTER,
      voteKeysBundleUrl: voteKeysArtifact.relativeUrl,
      voteKeysBundleHash: voteKeysArtifact.sha256,
      cryptoCore: {
        jsUrl: cryptoCoreJs.relativeUrl,
        jsHash: cryptoCoreJs.sha256,
        wasmUrl: cryptoCoreWasm.relativeUrl,
        wasmHash: cryptoCoreWasm.sha256,
      },
      relayerUrl: env.RELAYER_PUBLIC_URL,
      bundleVersion: `crypto-core:${specId}`,
      tallyPublicKey: tallyPublicKeyHex,
      preparedAt: new Date().toISOString(),
      buildError: null,
      specId,
      artifactIntegrity: {
        voteKeysCandidateCount: artifactIntegrity.voteKeysCandidateCount,
        verifierPublicInputCount: artifactIntegrity.verifierPublicInputCount,
      },
    }
  }

  failure(_context: ElectionCryptoContext, error: Error): ElectionArtifactsConfig {
    return {
      status: 'failed',
      specVersion: PROTOCOL_SPEC_VERSION,
      candidateCount: MAX_CANDIDATES,
      merkleTreeDepth: FIXED_MERKLE_TREE_DEPTH,
      merkleTreeCapacity: FIXED_MERKLE_TREE_CAPACITY,
      votesPerVoter: FIXED_VOTES_PER_VOTER,
      voteKeysBundleUrl: null,
      voteKeysBundleHash: null,
      cryptoCore: {
        jsUrl: null,
        jsHash: null,
        wasmUrl: null,
        wasmHash: null,
      },
      relayerUrl: null,
      bundleVersion: null,
      tallyPublicKey: null,
      preparedAt: null,
      buildError: error.message,
      specId: null,
      artifactIntegrity: null,
    }
  }
}

export const electionCryptoService = new ElectionCryptoService()

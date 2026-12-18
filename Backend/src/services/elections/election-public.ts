import { createPrivateKey, sign as signDetached } from 'node:crypto'
import { env } from '../../config/env.js'
import { elections } from '../../db/schema/elections.js'
import { sha256Hex, stableStringify } from '../../../../Shared/crypto/canonical-json.js'
import { deriveProtocolElectionId } from '../../../../Shared/crypto/hex.js'
import { buildCensusSnapshotStatus } from '../../../../Shared/crypto/election-lifecycle.js'
import { buildFrozenCensusArtifactPath } from '../../../../Shared/crypto/protocol.js'
import type {
  DkgStatusSummary,
  ElectionArtifactsConfig,
  ElectionPublicBundle,
  ElectionResponse,
  ElectionState,
  ElectionTier,
  OnChainElectionState,
  ReadyElectionArtifactsConfig,
  ReadyElectionPublicArtifactsConfig,
} from '../../types/index.js'
import { PROTOCOL_SPEC_VERSION as protocolSpecVersion } from '../../types/index.js'
import { computeEffectiveState } from './effective-state.service.js'

type ElectionRecord = typeof elections.$inferSelect

function buildPublicArtifactsConfig(
  artifactsConfig: ReadyElectionArtifactsConfig,
  onChainState: OnChainElectionState,
): ReadyElectionPublicArtifactsConfig {
  return {
    status: 'ready',
    specVersion: artifactsConfig.specVersion,
    candidateCount: artifactsConfig.candidateCount,
    merkleTreeDepth: artifactsConfig.merkleTreeDepth,
    merkleTreeCapacity: artifactsConfig.merkleTreeCapacity,
    votesPerVoter: artifactsConfig.votesPerVoter,
    voteKeysBundleUrl: resolvePublicAssetUrl(artifactsConfig.voteKeysBundleUrl),
    voteKeysBundleHash: artifactsConfig.voteKeysBundleHash,
    cryptoCore: {
      ...artifactsConfig.cryptoCore,
      jsUrl: resolvePublicAssetUrl(artifactsConfig.cryptoCore.jsUrl),
      wasmUrl: resolvePublicAssetUrl(artifactsConfig.cryptoCore.wasmUrl),
    },
    verifierContract: onChainState.verifierContract,
    electionContract: onChainState.electionContract,
    chainId: onChainState.chainId,
    relayerUrl: resolvePublicServiceUrl(artifactsConfig.relayerUrl),
    bundleVersion: artifactsConfig.bundleVersion,
    tallyPublicKey: artifactsConfig.tallyPublicKey ?? null,
    preparedAt: artifactsConfig.preparedAt,
    buildError: null,
    specId: artifactsConfig.specId,
    artifactIntegrity: artifactsConfig.artifactIntegrity
      ? {
          voteKeysCandidateCount: artifactsConfig.artifactIntegrity.voteKeysCandidateCount,
          verifierPublicInputCount: artifactsConfig.artifactIntegrity.verifierPublicInputCount,
        }
      : null,
  }
}

function bytesToHex(bytes: Uint8Array): string {
  return `0x${Buffer.from(bytes).toString('hex')}`
}

function getPublicBaseUrl(): string {
  return env.PUBLIC_BASE_URL ?? `http://localhost:${env.PORT}`
}

function getCaPublicBaseUrl(): string {
  return env.CA_PUBLIC_URL ?? env.CA_BASE_URL
}

function resolvePublicAssetUrl(assetRef: string): string {
  const base = getPublicBaseUrl()
  if (/^https?:\/\//.test(assetRef)) {
    // Re-resolve path against current PUBLIC_BASE_URL so stale origins
    // (e.g. https://localhost stored at election-prepare time) don't break
    // access from a different host.
    const pathStart = assetRef.indexOf('/', assetRef.indexOf('//') + 2)
    const path = pathStart >= 0 ? assetRef.slice(pathStart) : '/'
    return (base.endsWith('/') ? base.slice(0, -1) : base) + path
  }
  return new URL(assetRef, base).toString()
}

function resolvePublicServiceUrl(serviceRef: string): string {
  if (/^https?:\/\//.test(serviceRef)) {
    return serviceRef
  }
  return new URL(serviceRef, getPublicBaseUrl()).toString()
}

function signBundle(payload: string): string | null {
  if (!env.BUNDLE_SIGNING_PRIVATE_KEY) {
    return null
  }

  const privateKey = createPrivateKey(env.BUNDLE_SIGNING_PRIVATE_KEY.replace(/\\n/g, '\n'))
  return bytesToHex(signDetached(null, Buffer.from(payload), privateKey))
}

function extractDkgStatus(trusteesConfig: unknown): DkgStatusSummary {
  if (
    typeof trusteesConfig !== 'object'
    || trusteesConfig === null
    || !('dkg' in trusteesConfig)
    || typeof trusteesConfig.dkg !== 'object'
    || trusteesConfig.dkg === null
  ) {
    return {
      imported: false,
      ceremonyId: null,
      threshold: null,
      trusteeCount: null,
      tallyPublicKey: null,
      artifactHash: null,
      completedAt: null,
      importedAt: null,
      trustees: null,
    }
  }

  const dkg = trusteesConfig.dkg as Record<string, unknown>
  return {
    imported: true,
    ceremonyId: typeof dkg.ceremonyId === 'string' ? dkg.ceremonyId : null,
    threshold: typeof dkg.threshold === 'number' ? dkg.threshold : null,
    trusteeCount: typeof dkg.trusteeCount === 'number' ? dkg.trusteeCount : null,
    tallyPublicKey: typeof dkg.tallyPublicKey === 'string' ? dkg.tallyPublicKey : null,
    artifactHash: typeof dkg.artifactHash === 'string' ? dkg.artifactHash : null,
    completedAt: typeof dkg.completedAt === 'string' ? dkg.completedAt : null,
    importedAt: typeof dkg.importedAt === 'string' ? dkg.importedAt : null,
    trustees: Array.isArray(dkg.trustees)
      ? dkg.trustees.map((t: Record<string, unknown>) => ({
        trusteeId: String(t.trusteeId),
        trusteeIndex: Number(t.trusteeIndex),
        operationalPublicKey: String(t.operationalPublicKey),
      }))
      : null,
  }
}

export async function serializeElectionRecord(election: ElectionRecord): Promise<ElectionResponse> {
  const state = election.state as ElectionState
  const censusSnapshotStatus = buildCensusSnapshotStatus({
    merkleRoot: election.merkleRoot,
    snapshotHash: election.snapshotHash,
    onChainState: (election.onChainState as OnChainElectionState | null) ?? null,
  })
  const { effectiveState, effectiveStateReason } = await computeEffectiveState({
    state,
    openTime: election.openTime,
    closeTime: election.closeTime,
  })
  return {
    portalElectionId: election.id,
    protocolElectionId: deriveProtocolElectionId(election.id),
    title: election.title,
    description: election.description,
    options: election.options,
    openTime: election.openTime.toISOString(),
    closeTime: election.closeTime.toISOString(),
    state,
    effectiveState,
    effectiveStateReason,
    tier: election.tier as ElectionTier,
    votesCount: election.votesCount,
    rosterCount: election.rosterCount,
    registeredVotersCount: election.registeredVotersCount,
    results: election.results ?? null,
    merkleRoot: election.merkleRoot,
    snapshotHash: election.snapshotHash,
    censusSnapshotStatus,
    artifactsConfig: (election.artifactsConfig as ElectionArtifactsConfig | null) ?? null,
    onChainState: (election.onChainState as OnChainElectionState | null) ?? null,
    dkgStatus: extractDkgStatus(election.trusteesConfig),
    voterAccessConfig: election.voterAccessConfig ?? { mode: 'csv-upload' },
    createdAt: election.createdAt.toISOString(),
    updatedAt: election.updatedAt.toISOString(),
  }
}

export function buildElectionPublicBundle(
  election: ElectionRecord,
  artifactsConfig: ReadyElectionArtifactsConfig,
  onChainState: OnChainElectionState,
): ElectionPublicBundle {
  const snapshotUrl = election.snapshotHash && election.merkleRoot
    ? new URL(buildFrozenCensusArtifactPath(election.id), getCaPublicBaseUrl()).toString()
    : null

  const publicArtifactsConfig = buildPublicArtifactsConfig(
    artifactsConfig,
    onChainState,
  )

  const unsignedBundle = {
    specVersion: protocolSpecVersion,
    portalElectionId: election.id,
    state: election.state as ElectionState,
    title: election.title,
    options: election.options,
    openTime: election.openTime.toISOString(),
    closeTime: election.closeTime.toISOString(),
    candidateCount: artifactsConfig.candidateCount,
    votesPerVoter: artifactsConfig.votesPerVoter,
    merkleTreeDepth: artifactsConfig.merkleTreeDepth,
    merkleTreeCapacity: artifactsConfig.merkleTreeCapacity,
    merkleRoot: election.merkleRoot,
    snapshotHash: election.snapshotHash,
    snapshotUrl,
    tallyPublicKey: artifactsConfig.tallyPublicKey ?? null,
    artifactsConfig: publicArtifactsConfig,
    relayerUrl: publicArtifactsConfig.relayerUrl,
  }

  const payload = stableStringify(unsignedBundle)
  const bundleHash = sha256Hex(payload)

  return {
    ...unsignedBundle,
    bundleHash,
    bundleSignatureEd25519: signBundle(payload),
  }
}

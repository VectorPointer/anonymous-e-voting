import RAW_SPEC from './build-spec.json' with { type: 'json' }
import { deriveProtocolElectionId, normalizeFieldHexList } from './hex.js'

function requirePositiveInt(value, name) {
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`build-spec.json: ${name} must be a positive integer`)
  }
  return value
}

export const PROTOCOL_SPEC_VERSION = '2'
export const FROZEN_CENSUS_ARTIFACT_FILENAME = 'frozen-census.snapshot.json'
export const MAX_CANDIDATES = requirePositiveInt(RAW_SPEC.candidateCount, 'candidateCount')
export const FIXED_MERKLE_TREE_DEPTH = requirePositiveInt(RAW_SPEC.merkleTreeDepth, 'merkleTreeDepth')
export const FIXED_VOTES_PER_VOTER = requirePositiveInt(RAW_SPEC.votesPerVoter, 'votesPerVoter')
export const FIXED_MERKLE_TREE_CAPACITY = 2 ** FIXED_MERKLE_TREE_DEPTH
export const FIXED_CRYPTO_BUILD_SPEC = Object.freeze({
  candidateCount: MAX_CANDIDATES,
  merkleTreeDepth: FIXED_MERKLE_TREE_DEPTH,
  votesPerVoter: FIXED_VOTES_PER_VOTER,
})

export function buildFrozenCensusArtifactParts(portalElectionId) {
  const normalizedPortalElectionId = String(portalElectionId).trim()
  if (!normalizedPortalElectionId) {
    throw new Error('portalElectionId is required')
  }

  return ['elections', normalizedPortalElectionId, 'census', FROZEN_CENSUS_ARTIFACT_FILENAME]
}

export function buildFrozenCensusArtifactPath(portalElectionId) {
  return `/artifacts/${buildFrozenCensusArtifactParts(portalElectionId).join('/')}`
}

export function buildFrozenCensusSnapshot({
  specVersion = PROTOCOL_SPEC_VERSION,
  portalElectionId,
  merkleTreeDepth,
  commitments,
}) {
  const normalizedPortalElectionId = String(portalElectionId).trim()

  if (!normalizedPortalElectionId) {
    throw new Error('portalElectionId is required')
  }

  if (!Number.isInteger(merkleTreeDepth) || merkleTreeDepth < 1) {
    throw new Error('merkleTreeDepth must be a positive integer')
  }

  const canonicalCommitments = normalizeFieldHexList(commitments, 'commitments')

  return {
    specVersion,
    portalElectionId: normalizedPortalElectionId,
    protocolElectionId: deriveProtocolElectionId(normalizedPortalElectionId),
    merkleTreeDepth,
    commitmentCount: canonicalCommitments.length,
    commitments: canonicalCommitments,
  }
}

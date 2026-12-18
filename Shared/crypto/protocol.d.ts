export const PROTOCOL_SPEC_VERSION: '2'
export const FROZEN_CENSUS_ARTIFACT_FILENAME: string
export const MAX_CANDIDATES: 6
export const FIXED_MERKLE_TREE_DEPTH: 10
export const FIXED_VOTES_PER_VOTER: 1
export const FIXED_MERKLE_TREE_CAPACITY: number
export const FIXED_CRYPTO_BUILD_SPEC: {
  readonly candidateCount: 6
  readonly merkleTreeDepth: 10
  readonly votesPerVoter: 1
}

export function buildFrozenCensusArtifactParts(portalElectionId: string): string[]
export function buildFrozenCensusArtifactPath(portalElectionId: string): string
export function buildFrozenCensusSnapshot(input: {
  specVersion?: '2'
  portalElectionId: string
  merkleTreeDepth: number
  commitments: string[]
}): {
  specVersion: '2'
  portalElectionId: string
  protocolElectionId: string
  merkleTreeDepth: number
  commitmentCount: number
  commitments: string[]
}

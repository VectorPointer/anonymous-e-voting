export interface Groth16ArtifactIntegrity {
  voteKeysCandidateCount: number
  verifierPublicInputCount: number
  expectedVerifierPublicInputCount: number
}

export function expectedGroth16PublicInputCount(candidateCount: number): number

export function parseVoteKeysBundleCandidateCount(voteKeysBundle: ArrayBuffer | ArrayBufferView): number

export function parseVerifierPublicInputCount(verifierSource: string): number

export function buildGroth16ArtifactIntegrity(input: {
  candidateCount: number
  voteKeysBundle: ArrayBuffer | ArrayBufferView
  verifierSource: string
}): Groth16ArtifactIntegrity

export type {
  RelayerVoteAcceptance,
  RelayerVoteStatus,
  RelayerVoteStatusResponse,
  VoteCiphertext,
  VoteCiphertextPoint,
  VoteSubmissionPayload,
} from '../../../../Shared/crypto/contracts.js'

export interface Groth16ProofExport {
  A: [string, string]
  B: [[string, string], [string, string]]
  C: [string, string]
}

export interface VoteContractCallExport {
  publicInputs: string[]
  proof: Groth16ProofExport
}

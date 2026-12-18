export const VOTING_CONTRACT_ABI: readonly string[]
export const VOTING_VERIFIER_ABI: readonly string[]

export const VOTING_CONTRACT_PHASES: readonly ['Pending', 'VotingOpen', 'VotingClosed', 'TallyFinalized']
export type VotingContractPhase = (typeof VOTING_CONTRACT_PHASES)[number]

export function describeVotingContractPhase(value: unknown): VotingContractPhase | `Unknown(${string})`

export const VOTING_CONTRACT_ABI = Object.freeze([
  'function owner() view returns (address)',
  'function verifier() view returns (address)',
  'function protocolElectionId() view returns (uint256)',
  'function merkleRoot() view returns (uint256)',
  'function snapshotHash() view returns (bytes32)',
  'function k() view returns (uint256)',
  'function votingStartsAt() view returns (uint64)',
  'function votingEndsAt() view returns (uint64)',
  'function currentPhase() view returns (uint8)',
  'function isVotingOpen() view returns (bool)',
  'function expectedPublicInputCount() view returns (uint256)',
  'function threshold() view returns (uint256)',
  'function numAuth() view returns (uint256)',
  'function voteCount() view returns (uint256)',
  'function partialCount() view returns (uint256)',
  'function finalized() view returns (bool)',
  'function tallyPk() view returns (uint256 x, uint256 y)',
  'function authorities(uint256) view returns (address)',
  'function getAllMessagePoints() view returns (uint256[] memory xs, uint256[] memory ys)',
  'function getCiphertext(uint256 candidateIndex) view returns (uint256,uint256,uint256,uint256)',
  'function castVote(uint256[] calldata publicInputs, ((uint256,uint256),(uint256[2],uint256[2]),(uint256,uint256)) calldata proof) external',
  'function submitPartialDecrypt(uint256 authIndex, uint256[] calldata Dx, uint256[] calldata Dy) external',
  'function finalizeTally(uint256[] calldata authIndices, uint256[] calldata lagrangeCoeffs) external',
  'event VoteCast(uint256 indexed nullifier, uint256 protocolElectionId)',
  'event PartialDecryptionSubmitted(uint256 indexed authorityIndex)',
  'event TallyFinalized(uint256 timestamp)',
])

export const VOTING_VERIFIER_ABI = Object.freeze([
  'function owner() view returns (address)',
  'function nPub() view returns (uint256)',
])

export const VOTING_CONTRACT_PHASES = Object.freeze([
  'Pending',
  'VotingOpen',
  'VotingClosed',
  'TallyFinalized',
])

export function describeVotingContractPhase(value) {
  const phase = Number(value)
  switch (phase) {
    case 0:
      return 'Pending'
    case 1:
      return 'VotingOpen'
    case 2:
      return 'VotingClosed'
    case 3:
      return 'TallyFinalized'
    default:
      return `Unknown(${String(value)})`
  }
}

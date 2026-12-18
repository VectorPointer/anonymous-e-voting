import type {
  EffectiveElectionState,
  ElectionState,
} from '../crypto/contracts.js'

export interface AuditRosterEntry {
  userId: string
  used: boolean
}

export interface AuditCensusSnapshot {
  specVersion: string
  portalElectionId: string
  protocolElectionId: string
  merkleTreeDepth: number
  commitmentCount: number
  commitments: string[]
}

export interface AuditOverview<Election> {
  election: Election
}

export interface AuditRoster {
  portalElectionId: string
  roster: AuditRosterEntry[]
  totalCount: number
  registeredCount: number
  pendingCount: number
}

export interface AuditRegistrations {
  portalElectionId: string
  roster: AuditRosterEntry[]
  commitments: string[]
  totalRoster: number
  totalCommitments: number
}

export interface AuditCensus {
  portalElectionId: string
  snapshot: AuditCensusSnapshot | null
  snapshotHash: string | null
  onChainSnapshotHash: string | null
  hashesMatch: boolean | null
}

export interface AuditTally<DkgStatus> {
  portalElectionId: string
  state: string
  results: Record<string, number> | null
  options: string[]
  votesCount: number
  dkgStatus: DkgStatus
}

export interface AuditChain {
  portalElectionId: string
  chainId: string
  electionContract: string | null
  verifierContract: string | null
  relayerUrl: string | null
  merkleRoot: string | null
  snapshotHash: string | null
  tallyPublicKey: string | null
  voteKeysBundleHash: string | null
  voteKeysBundleUrl: string | null
  cryptoCoreJsHash: string | null
  cryptoCoreWasmHash: string | null
  bundleVersion: string | null
  specId: string | null
  specVersion: string | null
  candidateCount: number | null
  merkleTreeDepth: number | null
  votesCount: number
}

export interface AuditChainLogVoteEvent {
  order: number
  blockNumber: number
  blockHash: string
  blockTimestamp: number | null
  txHash: string
  txIndex: number
  logIndex: number
  nullifier: string
  nullifierHex: string
  protocolElectionId: string
  cumulativeVoteCountAfter: number
  from: string | null
  to: string | null
  gasUsed: string | null
  effectiveGasPrice: string | null
  txStatus: number | null
  isDuplicateNullifier: boolean
}

export interface AuditChainLogPartialEvent {
  authorityIndex: number
  blockNumber: number
  blockHash: string
  blockTimestamp: number | null
  txHash: string
  logIndex: number
}

export interface AuditChainLogTallyFinalizedEvent {
  blockNumber: number
  blockHash: string
  blockTimestamp: number | null
  txHash: string
  logIndex: number
  contractTimestamp: number
}

export interface AuditChainLogHeader {
  portalElectionId: string
  protocolElectionId: string
  chainId: string
  generatedAt: string
  finalized: boolean
  contracts: {
    electionContract: string
    verifierContract: string
    deploymentBlock: number | null
    deploymentTxHash: string | null
    deployer: string | null
    deployerVerifierKind: string | null
    owner: string
  }
  onChainConfig: {
    merkleRoot: string
    snapshotHash: string
    candidateCount: number
    tallyPublicKey: { x: string; y: string }
    threshold: number
    numAuthorities: number
    authorities: string[]
    phase: string
    votingWindow: { openTime: string; closeTime: string }
  }
  counters: {
    voteCount: number
    partialDecryptCount: number
    emittedVoteEvents: number
  }
}

export interface AuditChainLog {
  header: AuditChainLogHeader
  voteTrail: AuditChainLogVoteEvent[]
  partialDecryptions: AuditChainLogPartialEvent[]
  tallyFinalized: AuditChainLogTallyFinalizedEvent | null
  integrity: { canonicalSha256: string }
}

export interface AuditBundle<Election, DkgStatus> {
  overview: AuditOverview<Election>
  roster: AuditRoster
  registrations: AuditRegistrations
  census: AuditCensus
  tally: AuditTally<DkgStatus>
  chain: AuditChain
  chainLog: AuditChainLog | null
}

export interface AuditableElectionSummary {
  portalElectionId: string
  title: string
  state: ElectionState
  effectiveState: EffectiveElectionState
  openTime: string
  closeTime: string
  chainId: string | null
  electionContract: string | null
  verifierContract: string | null
  relayerUrl: string | null
  rpcUrl: string | null
  role: 'AUDITOR'
}

export interface AuditableElectionsResponse {
  elections: AuditableElectionSummary[]
}

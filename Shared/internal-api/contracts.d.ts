export type InternalElectionStateValue = 'SETUP' | 'REGISTRATION' | 'VOTING' | 'TALLYING' | 'CLOSED'

export interface InternalElectionConfig {
  readonly portalElectionId:   string
  readonly state:              InternalElectionStateValue
  readonly chainRef:           string
  readonly electionAddress:    string
  readonly chainId:            number
  readonly voteKeysBundleUrl:  string | null
  readonly voteKeysBundleHash: string | null
}

export interface InternalElectionDeploymentConfig {
  readonly portalElectionId: string
  readonly openTime:         string
  readonly closeTime:        string
  readonly candidateCount:   number
  readonly merkleRoot:       string
  readonly snapshotHash:     string
  readonly tallyPublicKey:   string
}

export interface InternalElectionState {
  readonly portalElectionId:   string
  readonly state:              InternalElectionStateValue
  readonly effectiveState:     string
  readonly openTime:           string
  readonly closeTime:          string
  readonly merkleRoot:         string | null
  readonly snapshotHash:       string | null
}

export interface RelayerChainWorkloadSummary {
  readonly chainRef:             string
  readonly queued:               number
  readonly broadcasting:         number
  readonly pendingConfirmation:  number
  readonly confirmed:            number
  readonly reverted:             number
  readonly active:               number
}

export interface RelayerChainDrainResponse {
  readonly drained:  boolean
  readonly workload: RelayerChainWorkloadSummary
}

export interface RelayerChainLifecycleResponse {
  readonly chainRef: string
  readonly paused:   boolean
  readonly workload?: RelayerChainWorkloadSummary
}

export interface InternalErrorResponse {
  readonly code:    string
  readonly message: string
  readonly service: string
  readonly traceId: string
}

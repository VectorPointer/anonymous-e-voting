import type { CensusSnapshotStatus, OnChainElectionState } from './contracts.js'

export interface CensusSnapshotLifecycleInput {
  state?: string | null
  merkleRoot?: string | null
  snapshotHash?: string | null
  onChainState?: Pick<OnChainElectionState, 'snapshotAnchor'> | null
}

export function hasFrozenCensusSnapshot(election: CensusSnapshotLifecycleInput): boolean
export function buildCensusSnapshotStatus(election: CensusSnapshotLifecycleInput): CensusSnapshotStatus
export function hasAnchoredCensusSnapshot(election: CensusSnapshotLifecycleInput): boolean
export function isVoterRegistrationOpen(election: CensusSnapshotLifecycleInput): boolean

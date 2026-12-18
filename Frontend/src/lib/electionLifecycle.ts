import type { Election } from '../types'
import {
  hasAnchoredCensusSnapshot as sharedHasAnchoredCensusSnapshot,
  hasFrozenCensusSnapshot as sharedHasFrozenCensusSnapshot,
  isVoterRegistrationOpen as sharedIsVoterRegistrationOpen,
} from '../../../Shared/crypto/election-lifecycle.js'

type CensusSnapshotState = Pick<Election, 'state' | 'merkleRoot' | 'snapshotHash' | 'onChainState'>

export function hasFrozenCensusSnapshot(election: CensusSnapshotState): boolean {
  return sharedHasFrozenCensusSnapshot(election)
}

export function hasAnchoredCensusSnapshot(election: CensusSnapshotState): boolean {
  return sharedHasAnchoredCensusSnapshot(election)
}

export function isVoterRegistrationOpen(election: CensusSnapshotState): boolean {
  return sharedIsVoterRegistrationOpen(election)
}

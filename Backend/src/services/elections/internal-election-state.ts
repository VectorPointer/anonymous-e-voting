import { createHash } from 'node:crypto'
import type { InternalElectionState } from '../../../../Shared/internal-api/contracts.js'
import { computeEffectiveState } from './effective-state.service.js'
import type { ElectionState } from '../../types/index.js'

interface ElectionStateSource {
  id: string
  state: ElectionState
  openTime: Date
  closeTime: Date
  merkleRoot: string | null
  snapshotHash: string | null
  updatedAt: Date
}

export async function buildInternalElectionState(
  election: ElectionStateSource,
): Promise<InternalElectionState> {
  const { effectiveState } = await computeEffectiveState({
    state: election.state,
    openTime: election.openTime,
    closeTime: election.closeTime,
  })

  return {
    portalElectionId: election.id,
    state: election.state,
    effectiveState,
    openTime: election.openTime.toISOString(),
    closeTime: election.closeTime.toISOString(),
    merkleRoot: election.merkleRoot,
    snapshotHash: election.snapshotHash,
  }
}

export function computeElectionStateETag(election: ElectionStateSource): string {
  const fingerprint = `${election.updatedAt.toISOString()}|${election.state}|${election.merkleRoot ?? ''}|${election.snapshotHash ?? ''}`
  return `"${createHash('sha256').update(fingerprint).digest('hex').slice(0, 16)}"`
}

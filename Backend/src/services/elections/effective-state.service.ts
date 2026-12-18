import type { ElectionState, EffectiveElectionState } from '../../types/index.js'

export interface EffectiveStateInputs {
  state: ElectionState
  openTime: Date
  closeTime: Date
  now?: Date
}

export interface EffectiveStateResult {
  effectiveState: EffectiveElectionState
  effectiveStateReason: string | null
}

export async function computeEffectiveState(
  input: EffectiveStateInputs,
): Promise<EffectiveStateResult> {
  if (input.state !== 'VOTING') {
    return { effectiveState: input.state, effectiveStateReason: null }
  }

  const now = input.now ?? new Date()
  if (now < input.openTime || now >= input.closeTime) {
    return { effectiveState: 'SCHEDULED', effectiveStateReason: null }
  }

  return { effectiveState: 'VOTING', effectiveStateReason: null }
}

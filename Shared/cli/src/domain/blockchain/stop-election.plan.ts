// Native Plan builder for `pti ops blockchain stop-election` (P24 Phase 3).

import type { ApplyContext } from '../../runtime/op-runner.ts'
import { basePlanSteps } from '../../runtime/op-runner.ts'
import type { Plan, SideEffect } from '../../core/plan.ts'
import { ValidationError } from '../../core/errors.ts'
import { envValue } from '../../core/env-file.ts'
import { CANONICAL_BESU_NODE_ROLES } from './config.ts'

export interface StopElectionInputs {
  readonly portalElectionId: string
  readonly chainRef: string
  readonly nodeRoles: readonly string[]
}

export function buildStopElectionPlan(ctx: ApplyContext): Plan<StopElectionInputs> {
  const portalElectionId = ctx.flags.confirmTokens['election-id'] ?? ''
  if (!portalElectionId) {
    throw new ValidationError('stop-election requires --confirm-election-id <portalElectionId>')
  }

  const chainRef = envValue(ctx.config.env, 'CHAIN_REF')

  const inputs: StopElectionInputs = { portalElectionId, chainRef, nodeRoles: CANONICAL_BESU_NODE_ROLES }

  const sideEffects: SideEffect[] = [
    { kind: 'container', description: `stop Besu containers for ${chainRef}: ${CANONICAL_BESU_NODE_ROLES.join(', ')}` },
  ]

  return {
    title: ctx.command,
    producedAt: ctx.clock.nowIso(),
    steps: [
      ...basePlanSteps(ctx),
      { description: `portalElectionId: ${portalElectionId}` },
      { description: `chainRef: ${chainRef}` },
      { description: `node roles: ${CANONICAL_BESU_NODE_ROLES.join(', ')}` },
    ],
    inputs,
    sideEffects,
    requiredSecrets: [],
    auditFields: { actor: ctx.mode, mode: ctx.mode },
  }
}

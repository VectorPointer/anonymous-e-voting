// Native Plan builder for `pti ops ceremonies join-tally` (P24 Phase 2).
// Used by external-operator trustees joining a tally ceremony.

import type { ApplyContext } from '../../runtime/op-runner.ts'
import { basePlanSteps } from '../../runtime/op-runner.ts'
import type { Plan, SideEffect } from '../../core/plan.ts'
import { ValidationError } from '../../core/errors.ts'
import { envValue, envValueOr } from '../../core/env-file.ts'

export interface JoinTallyInputs {
  readonly portalElectionId: string
  readonly tallyId: string
  readonly trusteeId: string
  readonly backendBaseUrl: string
  readonly routerUrl: string
}

export function buildJoinTallyPlan(ctx: ApplyContext): Plan<JoinTallyInputs> {
  const portalElectionId = envValueOr(ctx.config.env, 'PORTAL_ELECTION_ID', '')
  if (!portalElectionId) {
    throw new ValidationError('PORTAL_ELECTION_ID is required for join-tally')
  }

  const tallyId        = envValue(ctx.config.env, 'TALLY_ID')
  const trusteeId      = envValue(ctx.config.env, 'TRUSTEE_ID')
  const backendBaseUrl = envValue(ctx.config.env, 'BACKEND_BASE_URL')
  const routerUrl      = envValue(ctx.config.env, 'ROUTER_URL')

  const inputs: JoinTallyInputs = {
    portalElectionId,
    tallyId,
    trusteeId,
    backendBaseUrl,
    routerUrl,
  }

  const sideEffects: SideEffect[] = [
    { kind: 'api',     description: `fetch ceremony parameters from backend (${backendBaseUrl})` },
    { kind: 'network', description: `connect outbound to router: ${routerUrl}` },
    { kind: 'process', description: `compute partial decryption as trustee "${trusteeId}"` },
    { kind: 'network', description: 'send partial decryption to router' },
    { kind: 'disk',    description: 'write tally checkpoint locally' },
  ]

  const requiredSecrets: string[] = []
  if (ctx.config.env.CHECKPOINT_PASSPHRASE) requiredSecrets.push('CHECKPOINT_PASSPHRASE')

  return {
    title: ctx.command,
    producedAt: ctx.clock.nowIso(),
    steps: [
      ...basePlanSteps(ctx),
      { description: `portalElectionId: ${portalElectionId}` },
      { description: `tallyId: ${tallyId}` },
      { description: `trustee: ${trusteeId}` },
      { description: `backend: ${backendBaseUrl}` },
      { description: `router: ${routerUrl}` },
    ],
    inputs,
    sideEffects,
    requiredSecrets,
    expectedArtifacts: [
      `<TRUSTEES_DATA_DIR>/${trusteeId}/tally-${tallyId}/partial-decryption.json`,
    ],
    auditFields: { actor: trusteeId, mode: ctx.mode },
  }
}

// Native Plan builder for `pti ops ceremonies join-dkg` (P24 Phase 2).
// Used by external-operator trustees joining an in-progress DKG ceremony.

import type { ApplyContext } from '../../runtime/op-runner.ts'
import { basePlanSteps } from '../../runtime/op-runner.ts'
import type { Plan, SideEffect } from '../../core/plan.ts'
import { ValidationError } from '../../core/errors.ts'
import { envValue, envValueOr } from '../../core/env-file.ts'

export interface JoinDkgInputs {
  readonly portalElectionId: string
  readonly ceremonyId: string
  readonly trusteeId: string
  readonly trusteeIndex: number
  readonly threshold: number
  readonly trusteeCount: number
  readonly relayUrl: string
}

export function buildJoinDkgPlan(ctx: ApplyContext): Plan<JoinDkgInputs> {
  const portalElectionId = envValueOr(ctx.config.env, 'PORTAL_ELECTION_ID', '')
  if (!portalElectionId) {
    throw new ValidationError('PORTAL_ELECTION_ID is required for join-dkg')
  }

  const ceremonyId    = envValue(ctx.config.env, 'CEREMONY_ID')
  const trusteeId     = envValue(ctx.config.env, 'TRUSTEE_ID')
  const trusteeIndex  = Number(envValue(ctx.config.env, 'TRUSTEE_INDEX'))
  const threshold     = Number(envValue(ctx.config.env, 'PTI_THRESHOLD'))
  const trusteeCount  = Number(envValue(ctx.config.env, 'TRUSTEE_COUNT'))
  const relayUrl      = envValue(ctx.config.env, 'RELAY_URL')

  if (!Number.isInteger(trusteeIndex) || trusteeIndex < 0) {
    throw new ValidationError(`TRUSTEE_INDEX must be a non-negative integer`)
  }

  const inputs: JoinDkgInputs = {
    portalElectionId,
    ceremonyId,
    trusteeId,
    trusteeIndex,
    threshold,
    trusteeCount,
    relayUrl,
  }

  const sideEffects: SideEffect[] = [
    { kind: 'network', description: `connect outbound to DKG relay: ${relayUrl}` },
    { kind: 'process', description: `participate in DKG as trustee "${trusteeId}" (index ${trusteeIndex})` },
    { kind: 'disk',    description: 'write secret share and checkpoint locally' },
  ]

  const requiredSecrets: string[] = []
  if (ctx.config.env.CHECKPOINT_PASSPHRASE) requiredSecrets.push('CHECKPOINT_PASSPHRASE')

  return {
    title: ctx.command,
    producedAt: ctx.clock.nowIso(),
    steps: [
      ...basePlanSteps(ctx),
      { description: `portalElectionId: ${portalElectionId}` },
      { description: `ceremonyId: ${ceremonyId}` },
      { description: `trustee: ${trusteeId} (index ${trusteeIndex}, threshold ${threshold}/${trusteeCount})` },
      { description: `relay: ${relayUrl}` },
    ],
    inputs,
    sideEffects,
    requiredSecrets,
    expectedArtifacts: [
      `<TRUSTEES_DATA_DIR>/${trusteeId}/dkg-${ceremonyId}/secret-share.enc`,
    ],
    auditFields: { actor: trusteeId, mode: ctx.mode },
  }
}

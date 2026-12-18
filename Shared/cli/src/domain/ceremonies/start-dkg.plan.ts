// Native Plan builder for `pti ops ceremonies start-dkg` (P24 Phase 2).
// Replaces the @sh-fallback in the dry-run path; apply still uses the legacy
// script until Phase 2 is fully ported.

import type { ApplyContext } from '../../runtime/op-runner.ts'
import { basePlanSteps } from '../../runtime/op-runner.ts'
import type { Plan, SideEffect } from '../../core/plan.ts'
import { ValidationError } from '../../core/errors.ts'
import { parseCeremoniesConfig } from './config.ts'
import type { CeremoniesConfig } from './config.ts'

export interface StartDkgInputs {
  readonly portalElectionId: string
  readonly threshold: number
  readonly trusteeIds: readonly string[]
  readonly trusteeIps: readonly string[]
  readonly backendBaseUrl: string
  readonly relayPublicHost: string
  readonly relayPort: number
  readonly insecureLocalhost: boolean
}

export function buildStartDkgPlan(ctx: ApplyContext): Plan<StartDkgInputs> {
  const portalElectionId = ctx.flags.confirmTokens['election-id'] ?? ''
  if (!portalElectionId) {
    throw new ValidationError(
      'start-dkg requires --confirm-election-id <portalElectionId>',
    )
  }

  const cfg: CeremoniesConfig = parseCeremoniesConfig(ctx.config.env, ctx.mode, portalElectionId)

  const inputs: StartDkgInputs = {
    portalElectionId: cfg.portalElectionId,
    threshold: cfg.threshold,
    trusteeIds: cfg.trusteeIds,
    trusteeIps: cfg.trusteeIps,
    backendBaseUrl: cfg.backendBaseUrl,
    relayPublicHost: cfg.relayPublicHost,
    relayPort: cfg.relayPort,
    insecureLocalhost: cfg.insecureLocalhost,
  }

  const sideEffects: SideEffect[] = [
    { kind: 'process',   description: 'start DKG relay process' },
    { kind: 'process',   description: `start isego trustee (threshold ${cfg.threshold}/${cfg.trusteeIds.length})` },
    { kind: 'network',   description: `bind DKG relay on ${cfg.relayPublicHost || 'localhost'}:${cfg.relayPort}` },
    { kind: 'api',       description: `import DKG artifact to backend (${cfg.backendBaseUrl})` },
    { kind: 'disk',      description: `write trustee checkpoint to ${cfg.dataDir}` },
  ]

  const requiredSecrets = ['DKG_IMPORT_API_KEY']
  if (cfg.checkpointPassphrase !== null) requiredSecrets.push('CHECKPOINT_PASSPHRASE')

  return {
    title: ctx.command,
    producedAt: ctx.clock.nowIso(),
    steps: [
      ...basePlanSteps(ctx),
      { description: `portalElectionId: ${cfg.portalElectionId}` },
      { description: `trustees: ${cfg.trusteeIds.join(', ')} (threshold ${cfg.threshold}/${cfg.trusteeIds.length})` },
      { description: `relay host: ${cfg.relayPublicHost || '(localhost)'}` },
      { description: `allowed trustee IPs: ${cfg.trusteeIps.join(', ')}` },
      { description: `insecure-localhost: ${cfg.insecureLocalhost}` },
    ],
    inputs,
    sideEffects,
    requiredSecrets,
    expectedArtifacts: [
      `${cfg.dataDir}/isego/dkg-<protocolElectionId>/checkpoint.enc`,
    ],
    auditFields: { actor: ctx.mode, mode: ctx.mode },
  }
}

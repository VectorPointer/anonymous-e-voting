// Native Plan builder for `pti ops blockchain init-network` (P24 Phase 3).
// One-time bootstrap for the ISEGO coordinator host.

import type { ApplyContext } from '../../runtime/op-runner.ts'
import { basePlanSteps } from '../../runtime/op-runner.ts'
import type { Plan, SideEffect } from '../../core/plan.ts'
import { ValidationError } from '../../core/errors.ts'
import { envValue, envValueOr } from '../../core/env-file.ts'

export interface InitNetworkInputs {
  readonly clusterRef: string
  readonly besuDataDir: string
  readonly networkName: string
}

export function buildInitNetworkPlan(ctx: ApplyContext): Plan<InitNetworkInputs> {
  const clusterRef = ctx.flags.confirmTokens['cluster'] ?? ''
  if (!clusterRef) {
    throw new ValidationError('init-network requires --confirm-cluster <clusterRef>')
  }

  const besuDataDir  = envValue(ctx.config.env, 'BESU_BASE_DATA_DIR')
  const networkName  = envValueOr(ctx.config.env, 'NETWORK_NAME', 'pti-network')

  const inputs: InitNetworkInputs = { clusterRef, besuDataDir, networkName }

  const sideEffects: SideEffect[] = [
    { kind: 'disk',    description: `initialise ${besuDataDir} directory structure` },
    { kind: 'process', description: 'generate coordinator signing key (if absent)' },
    { kind: 'network', description: 'configure WireGuard interface for coordinator host' },
    { kind: 'disk',    description: 'write cluster manifest to besuDataDir/cluster.json' },
  ]

  return {
    title: ctx.command,
    producedAt: ctx.clock.nowIso(),
    steps: [
      ...basePlanSteps(ctx),
      { description: `clusterRef: ${clusterRef}` },
      { description: `besu data dir: ${besuDataDir}` },
      { description: `network name: ${networkName}` },
    ],
    inputs,
    sideEffects,
    requiredSecrets: [],
    expectedArtifacts: [
      `${besuDataDir}/cluster.json`,
      `${besuDataDir}/signing-key.pem`,
    ],
    auditFields: { actor: ctx.mode, mode: ctx.mode },
  }
}

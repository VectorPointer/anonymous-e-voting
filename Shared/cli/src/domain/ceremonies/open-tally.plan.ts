// Native Plan builder for `pti ops ceremonies open-tally` (P24 Phase 2).

import type { ApplyContext } from '../../runtime/op-runner.ts'
import { basePlanSteps } from '../../runtime/op-runner.ts'
import type { Plan, SideEffect } from '../../core/plan.ts'
import { ValidationError } from '../../core/errors.ts'
import { envValueOr } from '../../core/env-file.ts'
import { parseCeremoniesConfig } from './config.ts'
import type { CeremoniesConfig } from './config.ts'

export interface OpenTallyInputs {
  readonly portalElectionId: string
  readonly threshold: number
  readonly trusteeIds: readonly string[]
  readonly trusteeIps: readonly string[]
  readonly backendBaseUrl: string
  readonly routerAdminUrl: string
  readonly routerPublicHost: string
  readonly routerWsPort: number
  readonly chainRef: string
  readonly chainId: string
  readonly rpcUrl: string
}

export function buildOpenTallyPlan(ctx: ApplyContext): Plan<OpenTallyInputs> {
  const portalElectionId = ctx.flags.confirmTokens['election-id'] ?? ''
  if (!portalElectionId) {
    throw new ValidationError(
      'open-tally requires --confirm-election-id <portalElectionId>',
    )
  }

  const cfg: CeremoniesConfig = parseCeremoniesConfig(ctx.config.env, ctx.mode, portalElectionId)
  const chainRef = envValueOr(ctx.config.env, 'CHAIN_REF', '')
  const chainId  = envValueOr(ctx.config.env, 'CHAIN_ID', '')
  const rpcUrl   = envValueOr(ctx.config.env, 'RPC_URL', '')

  const inputs: OpenTallyInputs = {
    portalElectionId: cfg.portalElectionId,
    threshold: cfg.threshold,
    trusteeIds: cfg.trusteeIds,
    trusteeIps: cfg.trusteeIps,
    backendBaseUrl: cfg.backendBaseUrl,
    routerAdminUrl: cfg.routerAdminUrl,
    routerPublicHost: cfg.routerPublicHost,
    routerWsPort: cfg.routerWsPort,
    chainRef,
    chainId,
    rpcUrl,
  }

  const sideEffects: SideEffect[] = [
    { kind: 'api',     description: `open tally session at router admin (${cfg.routerAdminUrl})` },
    { kind: 'process', description: 'start isego tally trustee' },
    { kind: 'network', description: `trustee connects out to router ws://${cfg.routerPublicHost}:${cfg.routerWsPort}` },
    { kind: 'api',     description: 'router pushes tally result to backend when threshold reached' },
    { kind: 'disk',    description: `write tally checkpoint to ${cfg.dataDir}` },
  ]

  const requiredSecrets = ['ROUTER_ADMIN_API_KEY']
  if (cfg.checkpointPassphrase !== null) requiredSecrets.push('CHECKPOINT_PASSPHRASE')

  return {
    title: ctx.command,
    producedAt: ctx.clock.nowIso(),
    steps: [
      ...basePlanSteps(ctx),
      { description: `portalElectionId: ${cfg.portalElectionId}` },
      { description: `trustees: ${cfg.trusteeIds.join(', ')} (threshold ${cfg.threshold}/${cfg.trusteeIds.length})` },
      { description: `router admin: ${cfg.routerAdminUrl}` },
      { description: `router public ws: ${cfg.routerPublicHost}:${cfg.routerWsPort}` },
      { description: `chain: ${chainRef || '(not set)'}${chainId ? ` (id ${chainId})` : ''}` },
      { description: `allowed trustee IPs: ${cfg.trusteeIps.join(', ')}` },
    ],
    inputs,
    sideEffects,
    requiredSecrets,
    expectedArtifacts: [
      `${cfg.dataDir}/isego/tally-<tallyId>/checkpoint.enc`,
    ],
    auditFields: { actor: ctx.mode, mode: ctx.mode },
  }
}

// Native Plan builder for `pti ops blockchain check-election` (P24 Phase 3).
// Read-only diagnostic: chain head, validators, contract state.

import type { ApplyContext } from '../../runtime/op-runner.ts'
import { basePlanSteps } from '../../runtime/op-runner.ts'
import type { Plan, SideEffect } from '../../core/plan.ts'
import { envValue, envValueOr } from '../../core/env-file.ts'

export interface CheckElectionInputs {
  readonly chainRef: string
  readonly rpcUrl: string
  readonly backendBaseUrl: string
  readonly chainDataDir: string | null
}

export function buildCheckElectionPlan(ctx: ApplyContext): Plan<CheckElectionInputs> {
  const chainRef       = envValue(ctx.config.env, 'CHAIN_REF')
  const rpcUrl         = envValue(ctx.config.env, 'RPC_URL')
  const backendBaseUrl = envValue(ctx.config.env, 'BACKEND_BASE_URL')
  const chainId        = envValueOr(ctx.config.env, 'CHAIN_ID', 'unknown')
  const besuDataDir    = envValueOr(ctx.config.env, 'BESU_BASE_DATA_DIR', '')
  const chainDataDir   = besuDataDir ? `${besuDataDir}/chains/${chainRef}` : null

  const inputs: CheckElectionInputs = { chainRef, rpcUrl, backendBaseUrl, chainDataDir }

  const sideEffects: SideEffect[] = [
    { kind: 'api', description: `read chain head from ${rpcUrl}` },
    { kind: 'api', description: `read contract state from ${rpcUrl}` },
    { kind: 'api', description: `read election status from backend (${backendBaseUrl})` },
    ...(chainDataDir ? [{ kind: 'disk' as const, description: `inspect Besu chain data size at ${chainDataDir}` }] : []),
  ]

  return {
    title: ctx.command,
    producedAt: ctx.clock.nowIso(),
    steps: [
      ...basePlanSteps(ctx),
      { description: `chainRef: ${chainRef} (chainId ${chainId})` },
      { description: `rpc: ${rpcUrl}` },
      { description: `backend: ${backendBaseUrl}` },
      ...(chainDataDir ? [{ description: `besu chain data dir: ${chainDataDir}` }] : []),
    ],
    inputs,
    sideEffects,
    requiredSecrets: [],
    auditFields: { actor: ctx.mode, mode: ctx.mode },
  }
}

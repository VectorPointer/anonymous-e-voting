// Native Plan builder for `pti ops blockchain register-relayer-chain` (P24 Phase 3).
// Registers chainRef in the Relayer via audited API call (P13), not .env edit.

import type { ApplyContext } from '../../runtime/op-runner.ts'
import { basePlanSteps } from '../../runtime/op-runner.ts'
import type { Plan, SideEffect } from '../../core/plan.ts'
import { ValidationError } from '../../core/errors.ts'
import { envValue } from '../../core/env-file.ts'

export interface RegisterRelayerChainInputs {
  readonly portalElectionId: string
  readonly chainRef: string
  readonly chainId: number
  readonly rpcUrl: string
  readonly relayerAdminUrl: string
}

export function buildRegisterRelayerChainPlan(ctx: ApplyContext): Plan<RegisterRelayerChainInputs> {
  const portalElectionId = ctx.flags.confirmTokens['election-id'] ?? ''
  if (!portalElectionId) {
    throw new ValidationError('register-relayer-chain requires --confirm-election-id <portalElectionId>')
  }

  const chainRef       = envValue(ctx.config.env, 'CHAIN_REF')
  const chainIdRaw     = envValue(ctx.config.env, 'CHAIN_ID')
  const chainId        = Number(chainIdRaw)
  const rpcUrl         = envValue(ctx.config.env, 'RPC_URL')
  const relayerAdminUrl = envValue(ctx.config.env, 'RELAYER_ADMIN_URL')

  if (!Number.isInteger(chainId) || chainId < 1) {
    throw new ValidationError(`CHAIN_ID must be a positive integer, got "${chainIdRaw}"`)
  }

  const inputs: RegisterRelayerChainInputs = {
    portalElectionId,
    chainRef,
    chainId,
    rpcUrl,
    relayerAdminUrl,
  }

  // Per P13: registration is an audited API call, not .env mutation + SIGHUP.
  const sideEffects: SideEffect[] = [
    { kind: 'api', description: `POST chainRef="${chainRef}" to Relayer admin API (${relayerAdminUrl})` },
    { kind: 'api', description: 'Relayer hot-reloads chain without restart (P13 outbox-safe)' },
  ]

  return {
    title: ctx.command,
    producedAt: ctx.clock.nowIso(),
    steps: [
      ...basePlanSteps(ctx),
      { description: `portalElectionId: ${portalElectionId}` },
      { description: `chainRef: ${chainRef} (chainId ${chainId})` },
      { description: `rpc: ${rpcUrl}` },
      { description: `relayer admin: ${relayerAdminUrl}` },
    ],
    inputs,
    sideEffects,
    requiredSecrets: ['INTERNAL_API_KEY'],
    auditFields: { actor: ctx.mode, mode: ctx.mode },
  }
}

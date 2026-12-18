// Native Plan builder for `pti ops blockchain close-election-chain` (P27).
// Moves a chain from writable voting mode to read-only tally mode without
// stopping RPC, so tally can still verify/read on-chain votes.

import type { ApplyContext } from '../../runtime/op-runner.ts'
import { basePlanSteps } from '../../runtime/op-runner.ts'
import type { Plan, SideEffect } from '../../core/plan.ts'
import { ValidationError } from '../../core/errors.ts'
import { parseBlockchainConfig } from './config.ts'

export interface CloseElectionChainInputs {
  readonly portalElectionId: string
  readonly chainRef: string
  readonly chainId: number
  readonly rpcUrl: string
  readonly relayerAdminUrl: string
  readonly backendBaseUrl: string
  readonly confirmationsRequired: number
}

export function buildCloseElectionChainPlan(ctx: ApplyContext): Plan<CloseElectionChainInputs> {
  const portalElectionId = ctx.flags.confirmTokens['election-id'] ?? ''
  if (!portalElectionId) {
    throw new ValidationError('close-election-chain requires --confirm-election-id <portalElectionId>')
  }

  const cfg = parseBlockchainConfig(ctx.config.env, ctx.mode, portalElectionId)
  const confirmationsRequiredRaw = ctx.config.env.CONFIRMATIONS_REQUIRED ?? '1'
  const confirmationsRequired = Number(confirmationsRequiredRaw)
  if (!Number.isInteger(confirmationsRequired) || confirmationsRequired < 1) {
    throw new ValidationError(
      `CONFIRMATIONS_REQUIRED must be a positive integer, got "${confirmationsRequiredRaw}"`,
    )
  }

  const inputs: CloseElectionChainInputs = {
    portalElectionId: cfg.portalElectionId,
    chainRef: cfg.chainRef,
    chainId: cfg.chainId,
    rpcUrl: cfg.rpcUrl,
    relayerAdminUrl: cfg.relayerAdminUrl,
    backendBaseUrl: cfg.backendBaseUrl,
    confirmationsRequired,
  }

  const sideEffects: SideEffect[] = [
    { kind: 'api', description: `verify backend election is TALLYING or closed for ${portalElectionId}` },
    { kind: 'api', description: `pause chainRef="${cfg.chainRef}" in Relayer admin API (${cfg.relayerAdminUrl})` },
    { kind: 'api', description: 'drain Relayer outbox pending/broadcasting work for this chainRef' },
    { kind: 'api', description: `wait for ${confirmationsRequired} confirmation(s) for drained transactions` },
    { kind: 'api', description: `verify RPC remains readable at ${cfg.rpcUrl}` },
  ]

  return {
    title: ctx.command,
    producedAt: ctx.clock.nowIso(),
    steps: [
      ...basePlanSteps(ctx),
      { description: `portalElectionId: ${cfg.portalElectionId}` },
      { description: `chainRef: ${cfg.chainRef} (chainId ${cfg.chainId})` },
      { description: 'target chain state: VOTING_CLOSED_READ_ONLY' },
      { description: `relayer admin: ${cfg.relayerAdminUrl}` },
      { description: `rpc remains online: ${cfg.rpcUrl}` },
    ],
    inputs,
    sideEffects,
    requiredSecrets: ['INTERNAL_API_KEY'],
    auditFields: { actor: ctx.mode, mode: ctx.mode },
  }
}

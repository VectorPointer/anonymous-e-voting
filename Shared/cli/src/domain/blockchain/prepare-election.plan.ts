// Native Plan builder for `pti ops blockchain prepare-election` (P24 Phase 3).

import type { ApplyContext } from '../../runtime/op-runner.ts'
import { basePlanSteps } from '../../runtime/op-runner.ts'
import type { Plan, SideEffect } from '../../core/plan.ts'
import { ValidationError } from '../../core/errors.ts'
import { parseBlockchainConfig } from './config.ts'
import type { BlockchainConfig } from './config.ts'

export interface PrepareElectionInputs {
  readonly portalElectionId: string
  readonly chainRef: string
  readonly chainId: number
  readonly networkName: string
  readonly validatorCount: number
  readonly besuDataDir: string
  readonly chainDataDir: string
  readonly nodeRoles: readonly string[]
  readonly emptyBlockPeriodSeconds: number | null
}

export function buildPrepareElectionPlan(ctx: ApplyContext): Plan<PrepareElectionInputs> {
  const portalElectionId = ctx.flags.confirmTokens['election-id'] ?? ''
  if (!portalElectionId) {
    throw new ValidationError(
      'prepare-election requires --confirm-election-id <portalElectionId>',
    )
  }

  const cfg: BlockchainConfig = parseBlockchainConfig(ctx.config.env, ctx.mode, portalElectionId)

  const inputs: PrepareElectionInputs = {
    portalElectionId: cfg.portalElectionId,
    chainRef: cfg.chainRef,
    chainId: cfg.chainId,
    networkName: cfg.networkName,
    validatorCount: cfg.validatorCount,
    besuDataDir: cfg.besuDataDir,
    chainDataDir: cfg.chainDataDir,
    nodeRoles: cfg.nodeRoles,
    emptyBlockPeriodSeconds: cfg.emptyBlockPeriodSeconds,
  }

  const sideEffects: SideEffect[] = [
    { kind: 'disk',    description: `generate genesis.json for chainRef ${cfg.chainRef}` },
    { kind: 'disk',    description: 'generate static-nodes.json without a dedicated bootnode role' },
    { kind: 'disk',    description: `write node artifacts for ${cfg.nodeRoles.join(', ')}` },
    { kind: 'disk',    description: `write artifacts to ${cfg.chainDataDir}/` },
  ]

  return {
    title: ctx.command,
    producedAt: ctx.clock.nowIso(),
    steps: [
      ...basePlanSteps(ctx),
      { description: `portalElectionId: ${cfg.portalElectionId}` },
      { description: `chainRef: ${cfg.chainRef} (chainId ${cfg.chainId})` },
      { description: `network: ${cfg.networkName}` },
      { description: `validators: ${cfg.validatorCount}` },
      { description: `besu chain data dir: ${cfg.chainDataDir}` },
      { description: `node roles: ${cfg.nodeRoles.join(', ')}` },
    ],
    inputs,
    sideEffects,
    requiredSecrets: [],
    expectedArtifacts: [
      `${cfg.chainDataDir}/genesis.json`,
      `${cfg.chainDataDir}/static-nodes.json`,
      `${cfg.chainDataDir}/validator-*/key`,
    ],
    auditFields: { actor: ctx.mode, mode: ctx.mode },
  }
}

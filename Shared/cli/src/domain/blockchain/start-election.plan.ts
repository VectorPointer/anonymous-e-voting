// Native Plan builder for `pti ops blockchain start-election` (P24 Phase 3).

import type { ApplyContext } from '../../runtime/op-runner.ts'
import { basePlanSteps } from '../../runtime/op-runner.ts'
import type { Plan, SideEffect } from '../../core/plan.ts'
import { ValidationError } from '../../core/errors.ts'
import { parseBlockchainConfig } from './config.ts'
import type { BlockchainConfig } from './config.ts'

export interface StartElectionInputs {
  readonly portalElectionId: string
  readonly chainRef: string
  readonly chainId: number
  readonly rpcUrl: string
  readonly relayerAdminUrl: string
  readonly backendBaseUrl: string
  readonly besuDataDir: string
  readonly chainDataDir: string
  readonly nodeRoles: readonly string[]
  readonly dockerMemoryLimit: string | null
  readonly dockerLogMaxSize: string
  readonly dockerLogMaxFile: number
}

export function buildStartElectionPlan(ctx: ApplyContext): Plan<StartElectionInputs> {
  const portalElectionId = ctx.flags.confirmTokens['election-id'] ?? ''
  if (!portalElectionId) {
    throw new ValidationError(
      'start-election requires --confirm-election-id <portalElectionId>',
    )
  }

  const cfg: BlockchainConfig = parseBlockchainConfig(ctx.config.env, ctx.mode, portalElectionId)

  const inputs: StartElectionInputs = {
    portalElectionId: cfg.portalElectionId,
    chainRef: cfg.chainRef,
    chainId: cfg.chainId,
    rpcUrl: cfg.rpcUrl,
    relayerAdminUrl: cfg.relayerAdminUrl,
    backendBaseUrl: cfg.backendBaseUrl,
    besuDataDir: cfg.besuDataDir,
    chainDataDir: cfg.chainDataDir,
    nodeRoles: cfg.nodeRoles,
    dockerMemoryLimit: cfg.dockerMemoryLimit,
    dockerLogMaxSize: cfg.dockerLogMaxSize,
    dockerLogMaxFile: cfg.dockerLogMaxFile,
  }

  const sideEffects: SideEffect[] = [
    { kind: 'container', description: `start Besu nodes for ${cfg.chainRef}: ${cfg.nodeRoles.join(', ')}` },
    { kind: 'api',       description: 'deploy voting contract to Besu' },
    { kind: 'api',       description: `register contract in backend (${cfg.backendBaseUrl})` },
    { kind: 'api',       description: `register chainRef in Relayer (${cfg.relayerAdminUrl})` },
    { kind: 'disk',      description: `write deployment artifact to ${cfg.deploymentsDir}/${cfg.portalElectionId}.json` },
  ]

  return {
    title: ctx.command,
    producedAt: ctx.clock.nowIso(),
    steps: [
      ...basePlanSteps(ctx),
      { description: `portalElectionId: ${cfg.portalElectionId}` },
      { description: `chainRef: ${cfg.chainRef} (chainId ${cfg.chainId})` },
      { description: `rpc: ${cfg.rpcUrl}` },
      { description: `relayer admin: ${cfg.relayerAdminUrl}` },
      { description: `backend: ${cfg.backendBaseUrl}` },
      { description: `besu chain data dir: ${cfg.chainDataDir}` },
      { description: `node roles: ${cfg.nodeRoles.join(', ')}` },
    ],
    inputs,
    sideEffects,
    requiredSecrets: ['BACKEND_CONTRACT_IMPORT_KEY', 'INTERNAL_API_KEY'],
    expectedArtifacts: [
      `${cfg.deploymentsDir}/${cfg.portalElectionId}.json`,
    ],
    auditFields: { actor: ctx.mode, mode: ctx.mode },
  }
}

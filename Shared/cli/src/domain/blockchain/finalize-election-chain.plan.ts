// Native Plan builder for `pti ops blockchain finalize-election-chain` (P27).
// Archives the read-only chain evidence and stops Besu after tally is complete.

import type { ApplyContext } from '../../runtime/op-runner.ts'
import { basePlanSteps } from '../../runtime/op-runner.ts'
import type { Plan, SideEffect } from '../../core/plan.ts'
import { ValidationError } from '../../core/errors.ts'
import { envValueOr } from '../../core/env-file.ts'
import { parseBlockchainConfig } from './config.ts'

export interface FinalizeElectionChainInputs {
  readonly portalElectionId: string
  readonly chainRef: string
  readonly chainId: number
  readonly rpcUrl: string
  readonly backendBaseUrl: string
  readonly chainDataDir: string
  readonly archiveDir: string
  readonly nodeRoles: readonly string[]
}

export function buildFinalizeElectionChainPlan(ctx: ApplyContext): Plan<FinalizeElectionChainInputs> {
  const portalElectionId = ctx.flags.confirmTokens['election-id'] ?? ''
  if (!portalElectionId) {
    throw new ValidationError('finalize-election-chain requires --confirm-election-id <portalElectionId>')
  }

  const cfg = parseBlockchainConfig(ctx.config.env, ctx.mode, portalElectionId)
  const archiveDir = envValueOr(ctx.config.env, 'ARCHIVE_DIR', '.local/archive')

  const inputs: FinalizeElectionChainInputs = {
    portalElectionId: cfg.portalElectionId,
    chainRef: cfg.chainRef,
    chainId: cfg.chainId,
    rpcUrl: cfg.rpcUrl,
    backendBaseUrl: cfg.backendBaseUrl,
    chainDataDir: cfg.chainDataDir,
    archiveDir,
    nodeRoles: cfg.nodeRoles,
  }

  const sideEffects: SideEffect[] = [
    { kind: 'api', description: `verify backend election is CLOSED for ${portalElectionId}` },
    { kind: 'api', description: `read final block and contract state from ${cfg.rpcUrl}` },
    { kind: 'disk', description: `write audit archive under ${archiveDir}/${portalElectionId}/` },
    { kind: 'process', description: 'write checksums and sign archive when signing key is available' },
    { kind: 'container', description: `stop Besu containers: ${cfg.nodeRoles.join(', ')}` },
    { kind: 'api', description: 'record chain lifecycle state ARCHIVED/STOPPED' },
  ]

  return {
    title: ctx.command,
    producedAt: ctx.clock.nowIso(),
    steps: [
      ...basePlanSteps(ctx),
      { description: `portalElectionId: ${cfg.portalElectionId}` },
      { description: `chainRef: ${cfg.chainRef} (chainId ${cfg.chainId})` },
      { description: 'required source chain state: VOTING_CLOSED_READ_ONLY or TALLY_COMPLETED' },
      { description: 'target chain state: ARCHIVED then STOPPED' },
      { description: `besu chain data dir: ${cfg.chainDataDir}` },
      { description: `archive dir: ${archiveDir}` },
    ],
    inputs,
    sideEffects,
    requiredSecrets: [],
    expectedArtifacts: [`${archiveDir}/${portalElectionId}-audit-package.tar.gz`],
    auditFields: { actor: ctx.mode, mode: ctx.mode },
  }
}

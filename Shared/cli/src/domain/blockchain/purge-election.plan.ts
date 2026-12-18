// Native Plan builder for `pti ops blockchain purge-election` (P27).
// Deletes local chaindata only after archive verification and explicit policy.

import type { ApplyContext } from '../../runtime/op-runner.ts'
import { basePlanSteps } from '../../runtime/op-runner.ts'
import type { Plan, SideEffect } from '../../core/plan.ts'
import { ValidationError } from '../../core/errors.ts'
import { getRestFlag } from '../../runtime/parse-flags.ts'
import { envValueOr } from '../../core/env-file.ts'
import { parseBlockchainConfig } from './config.ts'

export interface PurgeElectionInputs {
  readonly portalElectionId: string
  readonly chainRef: string
  readonly chainDataDir: string
  readonly archiveDir: string
  readonly retentionPolicy: string
}

export function buildPurgeElectionPlan(ctx: ApplyContext): Plan<PurgeElectionInputs> {
  const portalElectionId = ctx.flags.confirmTokens['election-id'] ?? ''
  if (!portalElectionId) {
    throw new ValidationError('purge-election requires --confirm-election-id <portalElectionId>')
  }

  const cfg = parseBlockchainConfig(ctx.config.env, ctx.mode, portalElectionId)
  const archiveDir = envValueOr(ctx.config.env, 'ARCHIVE_DIR', '.local/archive')
  const retentionPolicy = getRestFlag(ctx.flags.rest, '--retention-policy')
    ?? cfg.chainDataRetentionPolicy

  if (!retentionPolicy) {
    throw new ValidationError('purge-election requires --retention-policy <policy> or CHAIN_DATA_RETENTION_POLICY')
  }

  const inputs: PurgeElectionInputs = {
    portalElectionId: cfg.portalElectionId,
    chainRef: cfg.chainRef,
    chainDataDir: cfg.chainDataDir,
    archiveDir,
    retentionPolicy,
  }

  const sideEffects: SideEffect[] = [
    { kind: 'disk', description: `verify archive exists under ${archiveDir}/${portalElectionId}/` },
    { kind: 'api', description: 'verify no pending lifecycle, tally, or relayer work remains' },
    { kind: 'disk', description: `delete local chaindata only under ${cfg.chainDataDir}` },
    { kind: 'api', description: 'record chain lifecycle state PURGED' },
  ]

  return {
    title: ctx.command,
    producedAt: ctx.clock.nowIso(),
    steps: [
      ...basePlanSteps(ctx),
      { description: `portalElectionId: ${cfg.portalElectionId}` },
      { description: `chainRef: ${cfg.chainRef}` },
      { description: `retention policy: ${retentionPolicy}` },
      { description: `purge allowlist path: ${cfg.chainDataDir}` },
    ],
    inputs,
    sideEffects,
    requiredSecrets: [],
    auditFields: { actor: ctx.mode, mode: ctx.mode },
  }
}

// Native Plan builder for `pti ops blockchain archive-election` (P24 Phase 3).

import type { ApplyContext } from '../../runtime/op-runner.ts'
import { basePlanSteps } from '../../runtime/op-runner.ts'
import type { Plan, SideEffect } from '../../core/plan.ts'
import { ValidationError } from '../../core/errors.ts'
import { envValue, envValueOr } from '../../core/env-file.ts'

export interface ArchiveElectionInputs {
  readonly portalElectionId: string
  readonly chainRef: string
  readonly besuDataDir: string
  readonly chainDataDir: string
  readonly archiveDir: string
}

export function buildArchiveElectionPlan(ctx: ApplyContext): Plan<ArchiveElectionInputs> {
  const portalElectionId = ctx.flags.confirmTokens['election-id'] ?? ''
  if (!portalElectionId) {
    throw new ValidationError('archive-election requires --confirm-election-id <portalElectionId>')
  }

  const chainRef    = envValue(ctx.config.env, 'CHAIN_REF')
  const besuDataDir = envValue(ctx.config.env, 'BESU_BASE_DATA_DIR')
  const chainDataDir = `${besuDataDir}/chains/${chainRef}`
  const archiveDir  = envValueOr(ctx.config.env, 'ARCHIVE_DIR', '.local/archive')

  const inputs: ArchiveElectionInputs = { portalElectionId, chainRef, besuDataDir, chainDataDir, archiveDir }

  const sideEffects: SideEffect[] = [
    { kind: 'api',  description: 'read final chain head and election contract state before packaging' },
    { kind: 'disk', description: `snapshot chaindata from ${chainDataDir}/` },
    { kind: 'disk', description: `write archive bundle to ${archiveDir}/${portalElectionId}/` },
    { kind: 'process', description: 'write checksums and sign archive when signing key is available' },
    { kind: 'api',  description: 'record archive completion in backend' },
  ]

  return {
    title: ctx.command,
    producedAt: ctx.clock.nowIso(),
    steps: [
      ...basePlanSteps(ctx),
      { description: `portalElectionId: ${portalElectionId}` },
      { description: `chainRef: ${chainRef}` },
      { description: `besu chain data dir: ${chainDataDir}` },
      { description: `archive dir: ${archiveDir}` },
    ],
    inputs,
    sideEffects,
    requiredSecrets: [],
    expectedArtifacts: [`${archiveDir}/${portalElectionId}/chaindata.tar.gz`],
    auditFields: { actor: ctx.mode, mode: ctx.mode },
  }
}

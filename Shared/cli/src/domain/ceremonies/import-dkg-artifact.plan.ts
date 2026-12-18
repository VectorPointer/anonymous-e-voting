// Native Plan builder for `pti ops ceremonies import-dkg-artifact` (P24 Phase 2).

import type { ApplyContext } from '../../runtime/op-runner.ts'
import { basePlanSteps } from '../../runtime/op-runner.ts'
import type { Plan, SideEffect } from '../../core/plan.ts'
import { ValidationError } from '../../core/errors.ts'
import { envValue } from '../../core/env-file.ts'
import { getRestFlag } from '../../runtime/parse-flags.ts'

export interface ImportDkgArtifactInputs {
  readonly artifactFile: string
  readonly trusteeDataDir: string
}

export function buildImportDkgArtifactPlan(ctx: ApplyContext): Plan<ImportDkgArtifactInputs> {
  const artifactFile = getRestFlag(ctx.flags.rest, '--file') ?? ''
  if (!artifactFile) {
    throw new ValidationError('import-dkg-artifact requires --file <path>')
  }

  const trusteeDataDir = envValue(ctx.config.env, 'TRUSTEES_DATA_DIR')

  const inputs: ImportDkgArtifactInputs = {
    artifactFile,
    trusteeDataDir,
  }

  const sideEffects: SideEffect[] = [
    { kind: 'disk', description: `read DKG artifact bundle from ${artifactFile}` },
    { kind: 'disk', description: `write verified artifact to ${trusteeDataDir}` },
  ]

  return {
    title: ctx.command,
    producedAt: ctx.clock.nowIso(),
    steps: [
      ...basePlanSteps(ctx),
      { description: `artifact file: ${artifactFile}` },
      { description: `trustee data dir: ${trusteeDataDir}` },
    ],
    inputs,
    sideEffects,
    requiredSecrets: [],
    expectedArtifacts: [
      `${trusteeDataDir}/dkg-artifact.json`,
    ],
    auditFields: { actor: ctx.mode, mode: ctx.mode },
  }
}

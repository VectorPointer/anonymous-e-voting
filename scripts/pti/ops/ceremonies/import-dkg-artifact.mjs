#!/usr/bin/env node
// @sh-fallback: apply delegates to Ceremonies/Trustees/import-dkg-artifact.sh (P24 Phase 2)
import { runOp, applyShFallback } from '../../../../Shared/cli/src/runtime/index.ts'
import { buildImportDkgArtifactPlan } from '../../../../Shared/cli/src/domain/ceremonies/import-dkg-artifact.plan.ts'

await runOp({
  command: 'ops ceremonies import-dkg-artifact',
  description: 'Import a signed DKG artifact bundle into the trustee state dir.',
  allowedModes: ['development-local', 'production-isego', 'external-operator'],
  helpExtra: 'Required: --file <path>   path to the signed DKG artifact bundle',
  buildPlan: buildImportDkgArtifactPlan,
  apply: applyShFallback(
    () => 'Ceremonies/Trustees/import-dkg-artifact.sh',
  ),
})

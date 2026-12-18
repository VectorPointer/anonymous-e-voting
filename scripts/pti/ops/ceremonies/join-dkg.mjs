#!/usr/bin/env node
// @sh-fallback: apply delegates to Ceremonies/external/join-dkg.sh (P24 Phase 2)
import { runOp, applyShFallback } from '../../../../Shared/cli/src/runtime/index.ts'
import { buildJoinDkgPlan } from '../../../../Shared/cli/src/domain/ceremonies/join-dkg.plan.ts'

await runOp({
  command: 'ops ceremonies join-dkg',
  description: 'Join an in-progress DKG ceremony as an external trustee.',
  allowedModes: ['external-operator'],
  buildPlan: buildJoinDkgPlan,
  apply: applyShFallback(
    () => 'Ceremonies/external/join-dkg.sh',
    {
      env: (env, flags) => ({
        ELECTION_UUID: flags.confirmTokens['election-id'] ?? env.ELECTION_UUID ?? '',
      }),
    },
  ),
})

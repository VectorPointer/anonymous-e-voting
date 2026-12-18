#!/usr/bin/env node
// @sh-fallback: apply delegates to Ceremonies/external/join-tally.sh (P24 Phase 2)
import { runOp, applyShFallback } from '../../../../Shared/cli/src/runtime/index.ts'
import { buildJoinTallyPlan } from '../../../../Shared/cli/src/domain/ceremonies/join-tally.plan.ts'

await runOp({
  command: 'ops ceremonies join-tally',
  description: 'Join the tally ceremony as an external trustee.',
  allowedModes: ['external-operator'],
  buildPlan: buildJoinTallyPlan,
  apply: applyShFallback(
    () => 'Ceremonies/external/join-tally.sh',
    {
      env: (env, flags) => ({
        ELECTION_UUID: flags.confirmTokens['election-id'] ?? env.ELECTION_UUID ?? '',
      }),
    },
  ),
})

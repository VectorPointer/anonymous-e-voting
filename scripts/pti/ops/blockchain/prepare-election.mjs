#!/usr/bin/env node
// @sh-fallback: apply delegates to Blockchain/Blockchain-VPN/isego/prepare-election.sh (P24 Phase 3)
// Native apply lands when blockchain domain is fully ported to TS.
import { runOp, applyShFallback } from '../../../../Shared/cli/src/runtime/index.ts'
import { buildPrepareElectionPlan } from '../../../../Shared/cli/src/domain/blockchain/prepare-election.plan.ts'

await runOp({
  command: 'ops blockchain prepare-election',
  description: 'Generate genesis material and allowlist for an upcoming election.',
  allowedModes: ['production-isego', 'development-local'],
  requiredConfirms: ['election-id'],
  buildPlan: buildPrepareElectionPlan,
  apply: applyShFallback(
    (env) => env.PTI_MODE === 'production-isego'
      ? 'Blockchain/Blockchain-VPN/isego/prepare-election.sh'
      : 'scripts/pti/ops/blockchain/_dev-prepare-election.sh',
    {
      env: (env, flags) => ({
        ELECTION_UUID: flags.confirmTokens['election-id'] ?? env.ELECTION_UUID ?? '',
      }),
    },
  ),
})

#!/usr/bin/env node
// @sh-fallback: apply delegates to Blockchain/Blockchain-VPN/isego/check-election.sh (P24 Phase 3)
import { runOp, applyShFallback } from '../../../../Shared/cli/src/runtime/index.ts'
import { buildCheckElectionPlan } from '../../../../Shared/cli/src/domain/blockchain/check-election.plan.ts'

await runOp({
  command: 'ops blockchain check-election',
  description: 'Read-only diagnostic of an election (chain head, validators, contract).',
  allowedModes: ['production-isego'],
  buildPlan: buildCheckElectionPlan,
  apply: applyShFallback(
    () => 'Blockchain/Blockchain-VPN/isego/check-election.sh',
    {
      env: (env, flags) => ({
        ELECTION_UUID: flags.confirmTokens['election-id'] ?? env.ELECTION_UUID ?? '',
      }),
    },
  ),
})

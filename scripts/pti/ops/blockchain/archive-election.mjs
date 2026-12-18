#!/usr/bin/env node
// @sh-fallback: apply delegates to Blockchain/Blockchain-VPN/*/archive-election.sh (P24 Phase 3)
import { runOp, applyShFallback } from '../../../../Shared/cli/src/runtime/index.ts'
import { buildArchiveElectionPlan } from '../../../../Shared/cli/src/domain/blockchain/archive-election.plan.ts'

await runOp({
  command: 'ops blockchain archive-election',
  description: 'Archive an election: collect chaindata, contract state, and audit.',
  allowedModes: ['production-isego', 'external-operator'],
  requiredConfirms: ['election-id'],
  buildPlan: buildArchiveElectionPlan,
  apply: applyShFallback(
    (env) => ({
      'production-isego':  'Blockchain/Blockchain-VPN/isego/archive-election.sh',
      'external-operator': 'Blockchain/Blockchain-VPN/external/archive-election.sh',
    }[env.PTI_MODE] ?? ''),
    {
      env: (env, flags) => ({
        ELECTION_UUID: flags.confirmTokens['election-id'] ?? env.ELECTION_UUID ?? '',
      }),
    },
  ),
})

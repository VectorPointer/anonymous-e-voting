#!/usr/bin/env node
import { runOp } from '../../../../Shared/cli/src/runtime/index.ts'
import { buildFinalizeElectionChainPlan } from '../../../../Shared/cli/src/domain/blockchain/finalize-election-chain.plan.ts'
import { applyFinalizeElectionChain } from '../../../../Shared/cli/src/runtime/blockchain/lifecycle.apply.ts'

await runOp({
  command: 'ops blockchain finalize-election-chain',
  description: 'Archive final chain evidence and stop Besu after tally is complete.',
  allowedModes: ['production-isego', 'development-local'],
  requiredConfirms: ['election-id'],
  buildPlan: buildFinalizeElectionChainPlan,
  apply: applyFinalizeElectionChain,
})

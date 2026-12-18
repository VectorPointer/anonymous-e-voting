#!/usr/bin/env node
import { runOp } from '../../../../Shared/cli/src/runtime/index.ts'
import { buildCloseElectionChainPlan } from '../../../../Shared/cli/src/domain/blockchain/close-election-chain.plan.ts'
import { applyCloseElectionChain } from '../../../../Shared/cli/src/runtime/blockchain/lifecycle.apply.ts'

await runOp({
  command: 'ops blockchain close-election-chain',
  description: 'Pause on-chain writes, drain Relayer work, and keep RPC readable for tally.',
  allowedModes: ['production-isego', 'development-local'],
  requiredConfirms: ['election-id'],
  buildPlan: buildCloseElectionChainPlan,
  apply: applyCloseElectionChain,
})

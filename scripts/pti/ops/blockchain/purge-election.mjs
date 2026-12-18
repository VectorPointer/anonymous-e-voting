#!/usr/bin/env node
import { runOp } from '../../../../Shared/cli/src/runtime/index.ts'
import { buildPurgeElectionPlan } from '../../../../Shared/cli/src/domain/blockchain/purge-election.plan.ts'
import { applyPurgeElection } from '../../../../Shared/cli/src/runtime/blockchain/lifecycle.apply.ts'

await runOp({
  command: 'ops blockchain purge-election',
  description: 'Delete local Besu chaindata only after verified archive and explicit retention policy.',
  allowedModes: ['production-isego', 'development-local'],
  requiredConfirms: ['election-id'],
  buildPlan: buildPurgeElectionPlan,
  apply: applyPurgeElection,
})

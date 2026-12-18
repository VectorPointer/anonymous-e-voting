#!/usr/bin/env node
// @sh-fallback: apply delegates to Blockchain/Blockchain-VPN/*/stop-election.sh (P24 Phase 3)
import path from 'node:path'
import { runOp, applyShFallback } from '../../../../Shared/cli/src/runtime/index.ts'
import { buildStopElectionPlan } from '../../../../Shared/cli/src/domain/blockchain/stop-election.plan.ts'

await runOp({
  command: 'ops blockchain stop-election',
  description: 'Stop the Besu network for an election (keeps data on disk).',
  allowedModes: ['production-isego', 'external-operator', 'development-local'],
  requiredConfirms: ['election-id'],
  buildPlan: buildStopElectionPlan,
  apply: applyShFallback(
    (env) => ({
      'production-isego':   'Blockchain/Blockchain-VPN/isego/stop-election.sh',
      'development-local':  'Blockchain/Blockchain-VPN/isego/stop-election.sh',
      'external-operator':  'Blockchain/Blockchain-VPN/external/stop-election.sh',
    }[env.PTI_MODE] ?? ''),
    {
      args: (env, _flags, ctx) => env.PTI_MODE === 'development-local'
        ? [
            '--config', path.join(ctx.repoRoot, 'Blockchain', 'Blockchain-VPN', 'config', 'dev.env'),
            '--election-id', env['BESU_ELECTION_ID'] ?? 'local-besu-001',
          ]
        : [],
      env: (env, flags) => ({
        ELECTION_UUID: flags.confirmTokens['election-id'] ?? env.ELECTION_UUID ?? '',
      }),
    },
  ),
})

#!/usr/bin/env node
// @sh-fallback: apply delegates to Blockchain/Blockchain-VPN/*/start-election.sh (P24 Phase 3)
// Native apply lands when blockchain domain is fully ported to TS.
import { runOp, applyShFallback } from '../../../../Shared/cli/src/runtime/index.ts'
import { buildStartElectionPlan } from '../../../../Shared/cli/src/domain/blockchain/start-election.plan.ts'

await runOp({
  command: 'ops blockchain start-election',
  description: 'Bring up the Besu network and deploy the election contract.',
  allowedModes: ['development-local', 'production-isego', 'external-operator'],
  requiredConfirms: ['election-id'],
  buildPlan: buildStartElectionPlan,
  apply: applyShFallback(
    (env) => ({
      'development-local': 'Blockchain/Blockchain-VPN/deploy-vote-stack.sh',
      'production-isego':  'Blockchain/Blockchain-VPN/isego/start-election.sh',
      'external-operator': 'Blockchain/Blockchain-VPN/external/start-election.sh',
    }[env.PTI_MODE] ?? ''),
    {
      args: (env, flags) => env.PTI_MODE === 'development-local'
        ? ['--portal-election-id', flags.confirmTokens['election-id'] ?? env.ELECTION_UUID ?? '']
        : [],
      env: (env, flags, ctx) => ({
        ELECTION_UUID: flags.confirmTokens['election-id'] ?? env.ELECTION_UUID ?? '',
        ...(env.BESU_BASE_DATA_DIR ? { BASE_DATA_DIR: env.BESU_BASE_DATA_DIR } : {}),
        BESU_DEV_CONFIG: ctx.config.path,
      }),
    },
  ),
})

#!/usr/bin/env node
// @sh-fallback: apply delegates to Blockchain/Blockchain-VPN/isego/register-relayer-chain.sh (P24 Phase 3)
// Native apply (P13 audited registration) lands when Relayer API is ported.
import { runOp, applyShFallback } from '../../../../Shared/cli/src/runtime/index.ts'
import { buildRegisterRelayerChainPlan } from '../../../../Shared/cli/src/domain/blockchain/register-relayer-chain.plan.ts'

await runOp({
  command: 'ops blockchain register-relayer-chain',
  description: 'Register the Relayer-side chain identity for an election (audited API, P13).',
  allowedModes: ['production-isego'],
  requiredConfirms: ['election-id'],
  buildPlan: buildRegisterRelayerChainPlan,
  apply: applyShFallback(
    () => 'Blockchain/Blockchain-VPN/isego/register-relayer-chain.sh',
    {
      env: (env, flags) => ({
        ELECTION_UUID: flags.confirmTokens['election-id'] ?? env.ELECTION_UUID ?? '',
      }),
    },
  ),
})

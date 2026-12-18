#!/usr/bin/env node
// @sh-fallback: apply delegates to Ceremonies/isego/start-dkg.sh (P24 Phase 2)
// Native apply lands when Ceremonies/Trustees/cli/ is ported to TS.
import { runOp, applyShFallback } from '../../../../Shared/cli/src/runtime/index.ts'
import { buildStartDkgPlan } from '../../../../Shared/cli/src/domain/ceremonies/start-dkg.plan.ts'
import { parseCeremoniesConfig } from '../../../../Shared/cli/src/domain/ceremonies/config.ts'

function startDkgArgs(env, flags, ctx) {
  const portalElectionId = flags.confirmTokens['election-id'] ?? env.ELECTION_UUID ?? ''
  const cfg = parseCeremoniesConfig(env, ctx.mode, portalElectionId)
  const args = [
    '--config', ctx.config.path,
    '--portal-election-id', cfg.portalElectionId,
    '--threshold', String(cfg.threshold),
    '--trustee-ids', cfg.trusteeIds.join(','),
    '--trustee-ips', cfg.trusteeIps.join(','),
    '--relay-port', String(cfg.relayPort),
    '--backend-base-url', cfg.backendBaseUrl,
    '--public-host', cfg.relayPublicHost || '127.0.0.1',
  ]
  if (cfg.insecureLocalhost) args.push('--insecure')
  return args
}

await runOp({
  command: 'ops ceremonies start-dkg',
  description: 'Start the DKG ceremony for an election (coordinator side).',
  allowedModes: ['development-local', 'production-isego'],
  requiredConfirms: ['election-id'],
  buildPlan: buildStartDkgPlan,
  apply: applyShFallback(
    (env) => env.PTI_MODE === 'production-isego'
      ? 'Ceremonies/isego/start-dkg.sh'
      : 'Ceremonies/run-dkg.sh',
    {
      args: startDkgArgs,
      env: (env, flags) => ({
        ELECTION_UUID: flags.confirmTokens['election-id'] ?? env.ELECTION_UUID ?? '',
        DKG_THRESHOLD: env.PTI_THRESHOLD ?? '',
        DKG_TRUSTEES:  env.PTI_TRUSTEES  ?? '',
      }),
    },
  ),
})

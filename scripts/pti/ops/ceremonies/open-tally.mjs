#!/usr/bin/env node
// @sh-fallback: apply delegates to Ceremonies/isego/open-tally.sh (P24 Phase 2)
// Native apply lands when Ceremonies/Trustees/cli/ is ported to TS.
import { runOp, applyShFallback } from '../../../../Shared/cli/src/runtime/index.ts'
import { buildOpenTallyPlan } from '../../../../Shared/cli/src/domain/ceremonies/open-tally.plan.ts'
import { parseCeremoniesConfig } from '../../../../Shared/cli/src/domain/ceremonies/config.ts'

function routerHttpPort(routerAdminUrl) {
  try {
    const url = new URL(routerAdminUrl)
    return url.port || (url.protocol === 'https:' ? '443' : '80')
  } catch {
    return '5001'
  }
}

function openTallyArgs(env, flags, ctx) {
  const portalElectionId = flags.confirmTokens['election-id'] ?? env.ELECTION_UUID ?? ''
  const cfg = parseCeremoniesConfig(env, ctx.mode, portalElectionId)
  const publicHostFlag = env.PTI_MODE === 'production-isego' ? '--router-public-host' : '--public-host'
  const args = [
    '--config', ctx.config.path,
    '--portal-election-id', cfg.portalElectionId,
    '--backend-base-url', cfg.backendBaseUrl,
    '--router-http-port', env.TRUSTEE_ROUTER_HTTP_PORT ?? routerHttpPort(cfg.routerAdminUrl),
    '--router-ws-port', String(cfg.routerWsPort),
    '--trustee-ips', cfg.trusteeIps.join(','),
    publicHostFlag, cfg.routerPublicHost || '127.0.0.1',
  ]
  if (env.CHAIN_REF) args.push('--chain-ref', env.CHAIN_REF)
  if (env.CHAIN_ID) args.push('--chain-id', env.CHAIN_ID)
  if (env.RPC_URL) args.push('--rpc-url', env.RPC_URL)
  if (cfg.insecureLocalhost) args.push('--insecure')
  return args
}

await runOp({
  command: 'ops ceremonies open-tally',
  description: 'Open the tally ceremony and produce the result.',
  allowedModes: ['development-local', 'production-isego'],
  requiredConfirms: ['election-id'],
  buildPlan: buildOpenTallyPlan,
  apply: applyShFallback(
    (env) => env.PTI_MODE === 'production-isego'
      ? 'Ceremonies/isego/open-tally.sh'
      : 'Ceremonies/run-tally.sh',
    {
      args: openTallyArgs,
      env: (env, flags) => ({
        ELECTION_UUID: flags.confirmTokens['election-id'] ?? env.ELECTION_UUID ?? '',
      }),
    },
  ),
})

// Calls `pti ops blockchain start-election` (development-local → deploy-vote-stack.sh).

import path from 'node:path'
import { runCommand } from '../lib/command.mjs'

export const meta = {
  name: 'deploy-chain',
  description: 'Bring up Besu and deploy via `pti ops blockchain start-election`',
  requires: ['election-id'],
}

export async function check(ctx) {
  const m = ctx.manifest.read()
  if (!m.electionIds?.current) return { ok: false, reason: 'no electionId in manifest' }
  return { ok: true }
}

export async function run(_argv, ctx) {
  const m = ctx.manifest.read()
  const PTI = path.join(ctx.repoRoot, 'scripts', 'pti', 'pti.mjs')
  const r = await runCommand(process.execPath, [
    ...process.execArgv, PTI, 'ops', 'blockchain', 'start-election',
    '--config', ctx.configFile,
    '--confirm-election-id', m.electionIds.current,
  ], { log: ctx.log })
  if (r.status !== 0) throw new Error(`start-election exited ${r.status}`)
}

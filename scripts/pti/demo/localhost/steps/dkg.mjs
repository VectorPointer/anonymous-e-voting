// Calls `pti ops ceremonies start-dkg` (development-local → run-dkg.sh;
// production-isego → isego/start-dkg.sh).

import path from 'node:path'
import { runCommand } from '../lib/command.mjs'

export const meta = {
  name: 'dkg',
  description: 'Run DKG ceremony via `pti ops ceremonies start-dkg`',
  requires: ['election-id'],
}

export async function check(ctx) {
  const m = ctx.manifest.read()
  if (!m.electionIds?.current) return { ok: false, reason: 'no electionId in manifest — run create-election first' }
  return { ok: true }
}

export async function run(_argv, ctx) {
  const m = ctx.manifest.read()
  const PTI = path.join(ctx.repoRoot, 'scripts', 'pti', 'pti.mjs')
  const r = await runCommand(process.execPath, [
    ...process.execArgv, PTI, 'ops', 'ceremonies', 'start-dkg',
    '--config', ctx.configFile,
    '--confirm-election-id', m.electionIds.current,
  ], { log: ctx.log })
  if (r.status !== 0) throw new Error(`start-dkg exited ${r.status}`)
}

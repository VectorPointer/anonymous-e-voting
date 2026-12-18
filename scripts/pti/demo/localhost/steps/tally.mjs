// Calls `pti ops ceremonies open-tally`.

import path from 'node:path'
import { runCommand } from '../lib/command.mjs'

export const meta = {
  name: 'tally',
  description: 'Open tally via `pti ops ceremonies open-tally`',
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
    ...process.execArgv, PTI, 'ops', 'ceremonies', 'open-tally',
    '--config', ctx.configFile,
    '--confirm-election-id', m.electionIds.current,
  ], { log: ctx.log })
  if (r.status !== 0) throw new Error(`open-tally exited ${r.status}`)
}

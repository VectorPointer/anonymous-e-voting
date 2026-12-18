// Transitions the election to TALLYING and closes chain writes. Besu RPC stays up for tally.

import path from 'node:path'
import { runCommand } from '../lib/command.mjs'

export const meta = {
  name: 'close-election',
  description: 'Transition election VOTING -> TALLYING and close chain writes',
  requires: ['election-id'],
}

export async function check(ctx) {
  const m = ctx.manifest.read()
  if (!m.electionIds?.current) return { ok: false, reason: 'no electionId in manifest' }
  return { ok: true }
}

export async function run(_argv, ctx) {
  const m = ctx.manifest.read()
  const r = await runCommand('npm', ['--prefix', path.join(ctx.repoRoot, 'Backend'), 'run', 'close:voting'], {
    env: { ...process.env, ELECTION_UUID: m.electionIds.current },
    log: ctx.log,
  })
  if (r.status !== 0) throw new Error(`close:voting exited ${r.status}`)

  const PTI = path.join(ctx.repoRoot, 'scripts', 'pti', 'pti.mjs')
  const closeChain = await runCommand(process.execPath, [
    ...process.execArgv, PTI, 'ops', 'blockchain', 'close-election-chain',
    '--config', ctx.configFile,
    '--confirm-election-id', m.electionIds.current,
  ], { log: ctx.log })
  if (closeChain.status !== 0) throw new Error(`close-election-chain exited ${closeChain.status}`)
}

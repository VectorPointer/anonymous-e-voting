// Transitions the election from REGISTRATION to VOTING via `npm run open:voting`.

import path from 'node:path'
import { runCommand } from '../lib/command.mjs'

export const meta = {
  name: 'open-voting',
  description: 'Open the election for voting (REGISTRATION → VOTING)',
  requires: ['election-id'],
}

export async function check(ctx) {
  const m = ctx.manifest.read()
  if (!m.electionIds?.current) return { ok: false, reason: 'no electionId in manifest' }
  return { ok: true }
}

export async function run(_argv, ctx) {
  const m = ctx.manifest.read()
  const r = await runCommand('npm', [
    '--prefix', path.join(ctx.repoRoot, 'Backend'),
    'run', 'open:voting',
  ], {
    env: { ...process.env, ELECTION_UUID: m.electionIds.current },
    log: ctx.log,
  })
  if (r.status !== 0) throw new Error(`open:voting exited ${r.status}`)
}

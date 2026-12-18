// Cast one vote via the Backend HTTP API.

import path from 'node:path'
import { runCommand } from '../lib/command.mjs'

export const meta = {
  name: 'cast-vote',
  description: 'Open the voter and submit a single ballot',
  requires: ['election-id'],
}

export async function check(ctx) {
  const m = ctx.manifest.read()
  if (!m.electionIds?.current) return { ok: false, reason: 'no electionId in manifest' }
  if (!ctx.scenario.vote?.voter) return { ok: false, reason: 'scenario.vote.voter missing' }
  return { ok: true }
}

export async function run(_argv, ctx) {
  const m = ctx.manifest.read()
  const voter = ctx.scenario.vote.voter
  const optionIndex = String(ctx.scenario.vote.option)
  ctx.log.info(`Backend: open:voter ${voter} ${optionIndex}`)
  const r = await runCommand('npm', [
    '--prefix', path.join(ctx.repoRoot, 'Backend'),
    'run', 'open:voter', '--', voter, optionIndex,
  ], {
    env: {
      ...process.env,
      ELECTION_UUID: m.electionIds.current,
      PTI_NO_BROWSER: '1',
    },
    log: ctx.log,
  })
  if (r.status !== 0) throw new Error(`open:voter exited ${r.status}`)
}

// Registers voter commitments with the CA for all entries in the scenario
// census. Must run after open-registration (voters are eligible) and before
// freeze-census (census locks). Saves seed data to .dev-seeds/<election-id>.json
// for use by the cast-vote step.

import path from 'node:path'
import { runCommand } from '../lib/command.mjs'

export const meta = {
  name: 'seed-voters',
  description: 'Register voter commitments with CA via `Backend seed:voters`',
  requires: ['election-id'],
}

export async function check(ctx) {
  const m = ctx.manifest.read()
  if (!m.electionIds?.current) return { ok: false, reason: 'no electionId in manifest — run create-election first' }
  if (!ctx.scenario.census) return { ok: false, reason: 'scenario.census missing' }
  return { ok: true }
}

export async function run(_argv, ctx) {
  const m = ctx.manifest.read()
  const censusFull = path.isAbsolute(ctx.scenario.census)
    ? ctx.scenario.census
    : path.join(ctx.repoRoot, ctx.scenario.census)

  const r = await runCommand(
    'npm',
    ['--prefix', path.join(ctx.repoRoot, 'Backend'), 'run', 'seed:voters'],
    {
      env: {
        ...process.env,
        ELECTION_UUID: m.electionIds.current,
        CENSUS_CSV: censusFull,
        PTI_NO_BROWSER: '1',
      },
      log: ctx.log,
    },
  )
  if (r.status !== 0) throw new Error(`seed:voters exited ${r.status}`)
}

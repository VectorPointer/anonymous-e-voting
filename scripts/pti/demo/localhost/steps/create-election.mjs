// Calls `pti ops blockchain prepare-election` (which in dev mode shells out
// to Backend's create:election + upload:census). Will be a typed call once
// Shared/cli/blockchain/prepare-election.ts lands.

import path from 'node:path'
import { runCommand } from '../lib/command.mjs'

export const meta = {
  name: 'create-election',
  description: 'Prepare a fresh election + upload census via `pti ops blockchain prepare-election`',
  requires: [],
}

export async function check(ctx) {
  if (!ctx.scenario.census) return { ok: false, reason: 'scenario.census missing' }
  return { ok: true }
}

export async function run(_argv, ctx) {
  const PTI = path.join(ctx.repoRoot, 'scripts', 'pti', 'pti.mjs')
  const censusFull = path.isAbsolute(ctx.scenario.census)
    ? ctx.scenario.census
    : path.join(ctx.repoRoot, ctx.scenario.census)
  const r = await runCommand(process.execPath, [
    ...process.execArgv, PTI, 'ops', 'blockchain', 'prepare-election',
    '--config', ctx.configFile,
    '--confirm-election-id', 'demo-localhost',
  ], { env: { ...process.env, CENSUS_CSV: censusFull }, log: ctx.log })
  if (r.status !== 0) throw new Error(`prepare-election exited ${r.status}`)

  // Backend writes the active election id to .dev-election. Capture it.
  try {
    const fs = await import('node:fs')
    const id = fs.readFileSync(path.join(ctx.repoRoot, '.dev-election'), 'utf8').trim()
    if (id) ctx.manifest.record({ electionIds: { current: id } })
  } catch { /* optional */ }
}

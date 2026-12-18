// Collects artifacts and finalizes the Besu chain after tally.

import { existsSync, cpSync } from 'node:fs'
import path from 'node:path'
import { runCommand } from '../lib/command.mjs'

export const meta = {
  name: 'archive',
  description: 'Collect artifacts and finalize Besu via `pti ops blockchain finalize-election-chain`',
  requires: ['election-id'],
}

export async function check(ctx) {
  const m = ctx.manifest.read()
  if (!m.electionIds?.current) return { ok: false, reason: 'no electionId in manifest' }
  return { ok: true }
}

export async function run(_argv, ctx) {
  const m = ctx.manifest.read()

  // Archive and stop the Besu network now that tally is complete.
  const PTI = path.join(ctx.repoRoot, 'scripts', 'pti', 'pti.mjs')
  const finalizeR = await runCommand(process.execPath, [
    ...process.execArgv, PTI, 'ops', 'blockchain', 'finalize-election-chain',
    '--config', ctx.configFile,
    '--confirm-election-id', m.electionIds.current,
  ], { log: ctx.log })
  if (finalizeR.status !== 0) throw new Error(`finalize-election-chain exited ${finalizeR.status}`)

  // Collect artifacts
  const dest = path.join(ctx.runDir, 'artifacts')
  const candidates = [
    path.join(ctx.repoRoot, 'Trustees', 'output'),
    path.join(ctx.repoRoot, 'Backend', 'output'),
    path.join(ctx.repoRoot, '.local', 'state', 'tally'),
  ]
  const collected = []
  for (const src of candidates) {
    if (!existsSync(src)) continue
    const target = path.join(dest, path.basename(src))
    cpSync(src, target, { recursive: true })
    collected.push(target)
  }
  ctx.manifest.record({ artifacts: { collected } })
  ctx.log.info(`archived ${collected.length} artifact dirs`)
}

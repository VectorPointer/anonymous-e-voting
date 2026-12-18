// Starts Backend, CA, Relayer via `scripts/dev.mjs start <svc>`.

import path from 'node:path'
import { existsSync } from 'node:fs'
import { checkStartServicesPreflight, firstError } from '../lib/preflight.mjs'
import { runCommand } from '../lib/command.mjs'

export const meta = {
  name: 'start-services',
  description: 'Start Backend, CA, Relayer via `dev.mjs start <svc>`',
  requires: [],
}

export async function check(ctx) {
  if (!existsSync(ctx.configFile)) return { ok: false, reason: `missing config: ${ctx.configFile}` }
  const failed = firstError(checkStartServicesPreflight(ctx.repoRoot))
  if (failed) return { ok: false, reason: `${failed.name}: ${failed.message}` }
  return { ok: true }
}

const DEV = (repoRoot) => path.join(repoRoot, 'scripts', 'dev.mjs')

const SERVICES = ['backend', 'ca', 'relayer']

export async function run(_argv, ctx) {
  for (const svc of SERVICES) {
    ctx.log.info(`dev.mjs start ${svc}`)
    const r = await runCommand(process.execPath, [...process.execArgv, DEV(ctx.repoRoot), 'start', svc], {
      env: { ...process.env, PTI_CONFIG: ctx.configFile },
      log: ctx.log,
    })
    if (r.status !== 0) throw new Error(`dev.mjs start ${svc} exited ${r.status}`)
  }
  ctx.manifest.record({ services: SERVICES })
}

// Installs workspace npm dependencies and populates .env files.
// Must be the first step so subsequent steps can rely on node_modules and env.

import { existsSync } from 'node:fs'
import path from 'node:path'
import { runCommand } from '../lib/command.mjs'

export const meta = {
  name: 'setup-workspace',
  description: 'npm install (workspace root) + populate-env --yes',
  requires: [],
}

export function check(_ctx) {
  // This step is always safe to run — npm install and populate-env are both
  // idempotent. The only hard requirement is that npm itself is reachable,
  // which is already guaranteed (we are running inside Node).
  return { ok: true }
}

function npmArgs(args) {
  if (process.env.npm_execpath) {
    return { cmd: process.execPath, args: [process.env.npm_execpath, ...args] }
  }
  return { cmd: process.platform === 'win32' ? 'npm.cmd' : 'npm', args }
}

export async function run(_argv, ctx) {
  // ── 1. npm install at workspace root ────────────────────────────────────────
  ctx.log.info('Running npm install at workspace root...')
  const { cmd, args } = npmArgs(['install', '--no-audit', '--no-fund'])
  const install = await runCommand(cmd, args, { cwd: ctx.repoRoot, log: ctx.log })
  if ((install.status ?? 1) !== 0) {
    throw new Error(`npm install failed (exit ${install.status ?? 'unknown'})`)
  }

  // ── 2. populate-env --yes (repair placeholder secrets, no-op if up-to-date) ─
  const populateScript = path.join(ctx.repoRoot, 'scripts', 'populate-env.sh')
  if (!existsSync(populateScript)) {
    ctx.log.warn('populate-env.sh not found — skipping env population')
  } else {
    ctx.log.info('Populating .env files...')
    const populate = await runCommand('bash', [populateScript, '--yes'], {
      cwd: ctx.repoRoot,
      log: ctx.log,
    })
    if ((populate.status ?? 1) !== 0) {
      throw new Error(`populate-env.sh --yes failed (exit ${populate.status ?? 'unknown'})`)
    }
  }

  ctx.manifest.record({ setup: 'ok' })
}

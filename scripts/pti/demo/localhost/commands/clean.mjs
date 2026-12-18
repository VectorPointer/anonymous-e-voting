#!/usr/bin/env node
// pti demo localhost clean — stop pids in manifest, then remove the run dir.

import path from 'node:path'
import { existsSync, rmSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { info, ok, warn, error, setJsonMode, isJsonMode } from '../../../lib/log.mjs'
import { EXIT } from '../../../lib/exit.mjs'
import { runDirFor, openManifest } from '../lib/manifest.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..')
const SAFE_PREFIX = path.join(ROOT, '.local', 'demo') + path.sep
const DEV = path.join(ROOT, 'scripts', 'dev.mjs')

function parse(argv) {
  const f = { runId: null, yes: false, json: false, help: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--run-id') f.runId = argv[++i]
    else if (a === '--yes') f.yes = true
    else if (a === '--json') f.json = true
    else if (a === '--help' || a === '-h') f.help = true
    else { error(`unknown flag: ${a}`); process.exit(EXIT.USAGE) }
  }
  return f
}

function help() {
  process.stdout.write('Usage: pti demo localhost clean --run-id <id> --yes\n')
}

const flags = parse(process.argv.slice(2))
if (flags.help) { help(); process.exit(EXIT.OK) }
setJsonMode(flags.json)

if (!flags.runId) { error('--run-id required'); process.exit(EXIT.USAGE) }
if (!flags.yes) { error('refusing to delete without --yes'); process.exit(EXIT.USAGE) }

const runDir = runDirFor(ROOT, flags.runId)
if (!runDir.startsWith(SAFE_PREFIX)) {
  error(`refusing to clean path outside ${SAFE_PREFIX}`)
  process.exit(EXIT.VALIDATION)
}
if (!existsSync(runDir)) { error(`run dir not found: ${runDir}`); process.exit(EXIT.VALIDATION) }

let stopped = []
try {
  const m = openManifest(runDir).read()
  const configFile = path.join(runDir, 'config', 'development.env')
  for (const svc of m.services ?? []) {
    const r = spawnSync(process.execPath, [...process.execArgv, DEV, 'stop', svc], {
      stdio: 'inherit',
      env: { ...process.env, PTI_CONFIG: configFile },
    })
    if (r.status !== 0) warn(`dev.mjs stop ${svc} exited ${r.status}`)
    else stopped.push(svc)
  }
} catch (e) {
  warn(`manifest unreadable, proceeding to remove: ${e.message}`)
}

rmSync(runDir, { recursive: true, force: true })

if (isJsonMode()) {
  process.stdout.write(JSON.stringify({ ok: true, runId: flags.runId, removed: runDir, stopped }) + '\n')
} else {
  ok(`removed ${runDir}`)
  if (stopped.length) info(`stopped: ${stopped.join(', ')}`)
}
process.exit(EXIT.OK)

#!/usr/bin/env node
// pti demo localhost status — read manifest + report step results and pid liveness.

import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { info, ok, warn, error, setJsonMode, isJsonMode } from '../../../lib/log.mjs'
import { EXIT } from '../../../lib/exit.mjs'
import { runDirFor, openManifest } from '../lib/manifest.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..')

function parse(argv) {
  const f = { runId: null, json: false, help: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--run-id') f.runId = argv[++i]
    else if (a === '--json') f.json = true
    else if (a === '--help' || a === '-h') f.help = true
    else { error(`unknown flag: ${a}`); process.exit(EXIT.USAGE) }
  }
  return f
}

const flags = parse(process.argv.slice(2))
if (flags.help) {
  process.stdout.write('Usage: pti demo localhost status --run-id <id> [--json]\n')
  process.exit(EXIT.OK)
}
setJsonMode(flags.json)
if (!flags.runId) { error('--run-id required'); process.exit(EXIT.USAGE) }

const runDir = runDirFor(ROOT, flags.runId)
let m
try { m = openManifest(runDir).read() }
catch (e) { error(e.message); process.exit(EXIT.VALIDATION) }

if (isJsonMode()) {
  process.stdout.write(JSON.stringify({ ok: true, runId: flags.runId, manifest: m }) + '\n')
} else {
  ok(`runId ${m.runId} — result: ${m.result}`)
  info(`scenario: ${m.scenario}  network: ${m.networkMode}  ipAuthBypassed: ${m.ipAuthBypassed}`)
  if ((m.services ?? []).length) info(`services: ${m.services.join(', ')}`)
  for (const s of m.steps ?? []) {
    const fn = s.result === 'ok' ? ok : (s.result === 'failed' ? error : warn)
    fn(`  step ${s.name}: ${s.result}${s.durationMs ? ` (${s.durationMs}ms)` : ''}`)
  }
}
process.exit(EXIT.OK)

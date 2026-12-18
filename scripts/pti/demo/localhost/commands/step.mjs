#!/usr/bin/env node
// Single-step entry. Used for manual resume / debug:
//   pti demo localhost <step> --run-id <id>
// The localhost dispatcher passes the step name as argv[0].

import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { info, ok, error, setJsonMode, isJsonMode } from '../../../lib/log.mjs'
import { EXIT } from '../../../lib/exit.mjs'
import { runDirFor, openManifest } from '../lib/manifest.mjs'
import { loadScenario } from '../lib/scenario.mjs'
import { runSteps } from '../lib/step-runner.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..', '..', '..', '..', '..')

const [stepName, ...rest] = process.argv.slice(2)
if (!stepName) { error('step name missing'); process.exit(EXIT.USAGE) }

function parse(argv) {
  const f = { runId: null, json: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--run-id') f.runId = argv[++i]
    else if (a === '--json') f.json = true
    else if (a === '--help' || a === '-h') {
      process.stdout.write(`Usage: pti demo localhost ${stepName} --run-id <id> [--json]\n`)
      process.exit(EXIT.OK)
    }
    else { error(`unknown flag: ${a}`); process.exit(EXIT.USAGE) }
  }
  return f
}

const flags = parse(rest)
setJsonMode(flags.json)
if (!flags.runId) { error('--run-id required'); process.exit(EXIT.USAGE) }

const runDir = runDirFor(ROOT, flags.runId)
const manifest = openManifest(runDir)
const m = manifest.read()

let scenario
try { scenario = loadScenario(ROOT, m.scenario) }
catch (e) { error(`scenario invalid: ${e.message}`); process.exit(EXIT.VALIDATION) }

const ctxBase = {
  runId: flags.runId,
  runDir,
  scenario,
  manifest,
  configFile: path.join(runDir, 'config', 'development.env'),
  repoRoot: ROOT,
}

info(`runId ${flags.runId} — step ${stepName}`)
const result = await runSteps({ steps: [stepName], ctxBase, log: { info, ok, error } })

if (!result.ok && result.phase === 'check') {
  error(`check ${result.failedStep}: ${result.reason}`)
  process.exit(EXIT.VALIDATION)
}
if (!result.ok) {
  error(`step ${result.failedStep} failed: ${result.error}`)
  error(`logs: ${result.logFile}`)
  error(`resume: ${result.resumeCommand}`)
  process.exit(EXIT.APPLY_ERROR)
}

if (isJsonMode()) process.stdout.write(JSON.stringify({ ok: true, runId: flags.runId, step: stepName }) + '\n')
else ok(`step ${stepName} complete`)
process.exit(EXIT.OK)

#!/usr/bin/env node
// pti demo localhost run — execute the full workflow end-to-end.

import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { info, ok, warn, error, setJsonMode, isJsonMode } from '../../../lib/log.mjs'
import { EXIT } from '../../../lib/exit.mjs'
import { runDoctorPreflight, summarizeChecks } from '../lib/preflight.mjs'
import { runDirFor, openManifest } from '../lib/manifest.mjs'
import { loadScenario } from '../lib/scenario.mjs'
import { prepare } from '../lib/prepare.mjs'
import { runSteps, STEP_ORDER } from '../lib/step-runner.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..')

function parse(argv) {
  const f = { scenario: null, runId: null, json: false, help: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--scenario') f.scenario = argv[++i]
    else if (a === '--run-id') f.runId = argv[++i]
    else if (a === '--json') f.json = true
    else if (a === '--help' || a === '-h') f.help = true
    else { error(`unknown flag: ${a}`); process.exit(EXIT.USAGE) }
  }
  return f
}

const flags = parse(process.argv.slice(2))
if (flags.help) {
  process.stdout.write('Usage: pti demo localhost run --scenario <name> [--run-id <id>] [--json]\n')
  process.exit(EXIT.OK)
}
setJsonMode(flags.json)

let runId = flags.runId
let scenarioName = flags.scenario
let runDir, manifest, scenario

if (!runId) {
  if (!scenarioName) { error('either --run-id or --scenario required'); process.exit(EXIT.USAGE) }
  try {
    const p = prepare({ repoRoot: ROOT, scenarioName })
    runId = p.runId
    runDir = p.runDir
    scenario = p.scenario
  } catch (e) { error(`prepare failed: ${e.message}`); process.exit(EXIT.APPLY_ERROR) }
  manifest = openManifest(runDir)
} else {
  runDir = runDirFor(ROOT, runId)
  manifest = openManifest(runDir)
  const m = manifest.read()
  scenarioName = scenarioName ?? m.scenario
  try { scenario = loadScenario(ROOT, scenarioName) }
  catch (e) { error(`scenario invalid: ${e.message}`); process.exit(EXIT.VALIDATION) }
}

const ctxBase = {
  runId,
  runDir,
  scenario,
  manifest,
  configFile: path.join(runDir, 'config', 'development.env'),
  repoRoot: ROOT,
}

// Preflight: check static prerequisites only (node, cli tools, docker, ports).
// Workspace deps are intentionally excluded here — the setup-workspace step
// installs them as the first action so the demo is self-bootstrapping.
info('Running preflight checks...')
const preflightChecks = await runDoctorPreflight({ repoRoot: ROOT, scenarioName, checkDeps: false })
for (const c of preflightChecks) {
  if (c.level === 'error') error(`preflight: ${c.name}: ${c.message}`)
  else if (c.level === 'warn') warn(`preflight: ${c.name}: ${c.message}`)
}
const { ok: preflightOk, errors: preflightErrors } = summarizeChecks(preflightChecks)
if (!preflightOk) {
  error(`${preflightErrors} prerequisite(s) not met — run scripts/bootstrap-host.sh --yes and retry`)
  process.exit(EXIT.VALIDATION)
}

info(`runId ${runId}`)
const result = await runSteps({ steps: STEP_ORDER, ctxBase, log: { info, ok, error } })

if (!result.ok && result.phase === 'check') {
  error(`check ${result.failedStep}: ${result.reason}`)
  manifest.record({ result: 'check-failed', finishedAt: new Date().toISOString() })
  process.exit(EXIT.VALIDATION)
}
if (!result.ok) {
  error(`step ${result.failedStep} failed: ${result.error}`)
  error(`logs: ${result.logFile}`)
  error(`resume: ${result.resumeCommand}`)
  manifest.record({ result: 'failed', finishedAt: new Date().toISOString() })
  process.exit(EXIT.APPLY_ERROR)
}

manifest.record({ result: 'ok', finishedAt: new Date().toISOString() })
if (isJsonMode()) process.stdout.write(JSON.stringify({ ok: true, runId }) + '\n')
else ok(`workflow complete — runId ${runId}`)
process.exit(EXIT.OK)

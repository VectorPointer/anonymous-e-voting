#!/usr/bin/env node
// pti demo localhost prepare — create run dir + generate config from scenario.

import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { info, ok, error, setJsonMode, isJsonMode } from '../../../lib/log.mjs'
import { EXIT } from '../../../lib/exit.mjs'
import { prepare } from '../lib/prepare.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..')

function parse(argv) {
  const f = { scenario: null, json: false, runId: null, help: false }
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

function help() {
  process.stdout.write([
    'Usage: pti demo localhost prepare --scenario <name> [--run-id <id>] [--json]',
    '',
    'Creates .local/demo/<run-id>/ and generates a development.env from',
    'config/examples/development.local.env.example + scenario fixtures.',
    'No services are started.',
    '',
  ].join('\n'))
}

const flags = parse(process.argv.slice(2))
if (flags.help) { help(); process.exit(EXIT.OK) }
setJsonMode(flags.json)

if (!flags.scenario) {
  error('--scenario <name> required')
  process.exit(EXIT.USAGE)
}

if (process.env.PTI_MODE && process.env.PTI_MODE !== 'development-local') {
  error(`PTI_MODE=${process.env.PTI_MODE} — refusing to prepare; expected development-local`)
  process.exit(EXIT.VALIDATION)
}

let result
try {
  result = prepare({ repoRoot: ROOT, scenarioName: flags.scenario, runId: flags.runId })
} catch (e) {
  error(e.message)
  process.exit(EXIT.APPLY_ERROR)
}

const { runId, runDir, configFile } = result

if (isJsonMode()) {
  process.stdout.write(JSON.stringify({ ok: true, runId, runDir, configFile }) + '\n')
} else {
  ok(`runId: ${runId}`)
  info(`runDir: ${runDir}`)
  info(`config: ${configFile}`)
}
process.exit(EXIT.OK)

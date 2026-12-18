#!/usr/bin/env node
// pti demo localhost — dispatcher for the localhost workflow runner.

import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { existsSync } from 'node:fs'

const HERE = path.dirname(fileURLToPath(import.meta.url))

const COMMANDS = {
  doctor: 'commands/doctor.mjs',
  prepare: 'commands/prepare.mjs',
  run: 'commands/run.mjs',
  status: 'commands/status.mjs',
  clean: 'commands/clean.mjs',
  // Step-by-step entry points share a single dispatcher file.
  'setup-workspace': 'commands/step.mjs',
  'start-services':  'commands/step.mjs',
  'create-election': 'commands/step.mjs',
  dkg:               'commands/step.mjs',
  'seed-voters':     'commands/step.mjs',
  'freeze-census':   'commands/step.mjs',
  'deploy-chain':    'commands/step.mjs',
  'open-voting':     'commands/step.mjs',
  'cast-vote':       'commands/step.mjs',
  'close-election':  'commands/step.mjs',
  tally:             'commands/step.mjs',
  archive:           'commands/step.mjs',
}

function help() {
  process.stdout.write([
    'pti demo localhost — local rehearsal runner',
    '',
    'Commands:',
    '  doctor                       Localhost prerequisite checks (no side effects)',
    '  prepare --scenario <name>    Create run dir + generate config',
    '  run --scenario <name>        Execute the full workflow end-to-end',
    '  status --run-id <id>         Read manifest + report health',
    '  clean --run-id <id> --yes    Stop services + remove run dir',
    '',
    'Step-by-step:',
    '  setup-workspace | start-services | create-election | dkg | seed-voters |',
    '  freeze-census | deploy-chain | open-voting | cast-vote | close-election |',
    '  tally | archive  (all require --run-id)',
    '',
  ].join('\n'))
}

const [sub, ...rest] = process.argv.slice(2)

if (!sub || sub === '--help' || sub === '-h') {
  help()
  process.exit(0)
}

const tool = COMMANDS[sub]
if (!tool) {
  process.stderr.write(`[ERROR] unknown subcommand: demo localhost ${sub}\n`)
  help()
  process.exit(2)
}

const target = path.join(HERE, tool)
if (!existsSync(target)) {
  process.stderr.write(`[ERROR] command missing on disk: ${target}\n`)
  process.exit(5)
}

// Step dispatcher needs to know which step name was invoked.
const args = tool.endsWith('step.mjs') ? [sub, ...rest] : rest
const r = spawnSync(process.execPath, [...process.execArgv, target, ...args], { stdio: 'inherit' })
process.exit(r.status ?? 1)

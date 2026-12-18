#!/usr/bin/env node
// pti — root dispatcher. Resolves a subcommand and forwards execution to a
// focused tool script. Namespaces are entries of the form
// `{ namespace: true, file }`.

import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { existsSync } from 'node:fs'

const HERE = path.dirname(fileURLToPath(import.meta.url))

const TOOLS = {
  doctor:            'doctor.mjs',
  'config-init':     'config-init.mjs',
  'config-validate': 'config-validate.mjs',
  'config-diff':     'config-diff.mjs',
  'audit-show':      'audit-show.mjs',
  'audit-append':    'audit-append.mjs',
  dev:  { namespace: true, file: '../dev.mjs' },
  demo: { namespace: true, file: 'demo/index.mjs' },
  ops:  { namespace: true, file: 'ops/index.mjs' },
}

function help() {
  process.stdout.write([
    'pti — operational CLI',
    '',
    'Subcommands:',
    ...Object.keys(TOOLS).sort().map((n) => `  ${n}`),
    '',
    'Run "pti <subcommand> --help" for details.',
    '',
  ].join('\n'))
}

const [sub, ...rest] = process.argv.slice(2)
if (!sub || sub === '--help' || sub === '-h') { help(); process.exit(0) }

const tool = TOOLS[sub]
if (!tool) {
  process.stderr.write(`[ERROR] unknown subcommand: ${sub}\n`)
  help()
  process.exit(2)
}

const targetFile = typeof tool === 'string' ? tool : tool.file
const target = path.join(HERE, targetFile)
if (!existsSync(target)) {
  process.stderr.write(`[ERROR] tool missing on disk: ${target}\n`)
  process.exit(5)
}

// Children inherit the parent's flags so `--experimental-strip-types`
// propagates through the whole dispatcher chain. This is what lets .mjs
// files import .ts modules from Shared/cli/ without a build step.
const r = spawnSync(process.execPath, [...process.execArgv, target, ...rest], { stdio: 'inherit' })
process.exit(r.status ?? 1)

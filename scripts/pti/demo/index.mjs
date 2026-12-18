#!/usr/bin/env node
// pti demo — namespace dispatcher. Forwards remaining argv to the chosen subspace.

import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { existsSync } from 'node:fs'

const HERE = path.dirname(fileURLToPath(import.meta.url))

const TOOLS = {
  localhost: { namespace: true, file: 'localhost/index.mjs' },
}

function help() {
  process.stdout.write([
    'pti demo — local rehearsal command tree',
    '',
    'Subcommands:',
    ...Object.keys(TOOLS).sort().map((n) => `  ${n}`),
    '',
    'Run "pti demo <subcommand> --help" for details.',
    '',
  ].join('\n'))
}

const [sub, ...rest] = process.argv.slice(2)

if (!sub || sub === '--help' || sub === '-h') {
  help()
  process.exit(0)
}

const tool = TOOLS[sub]
if (!tool) {
  process.stderr.write(`[ERROR] unknown subcommand: demo ${sub}\n`)
  help()
  process.exit(2)
}

const targetFile = typeof tool === 'string' ? tool : tool.file
const target = path.join(HERE, targetFile)
if (!existsSync(target)) {
  process.stderr.write(`[ERROR] tool missing on disk: ${target}\n`)
  process.exit(5)
}

const r = spawnSync(process.execPath, [...process.execArgv, target, ...rest], { stdio: 'inherit' })
process.exit(r.status ?? 1)

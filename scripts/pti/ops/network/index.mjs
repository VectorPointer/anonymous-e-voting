#!/usr/bin/env node
// pti ops network — networking operations (currently: WireGuard).

import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { existsSync } from 'node:fs'

const HERE = path.dirname(fileURLToPath(import.meta.url))

const TOOLS = {
  wireguard: { namespace: true, file: 'wireguard/index.mjs' },
}

function help() {
  process.stdout.write([
    'pti ops network — networking operations',
    '',
    'Subnamespaces:',
    ...Object.keys(TOOLS).sort().map((n) => `  ${n}`),
    '',
  ].join('\n'))
}

const [sub, ...rest] = process.argv.slice(2)
if (!sub || sub === '--help' || sub === '-h') { help(); process.exit(0) }
const tool = TOOLS[sub]
if (!tool) { process.stderr.write(`[ERROR] unknown network namespace: ${sub}\n`); help(); process.exit(2) }
const target = path.join(HERE, tool.file)
if (!existsSync(target)) { process.stderr.write(`[ERROR] missing: ${target}\n`); process.exit(5) }
const r = spawnSync(process.execPath, [...process.execArgv, target, ...rest], { stdio: 'inherit' })
process.exit(r.status ?? 1)

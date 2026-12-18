#!/usr/bin/env node
// pti ops blockchain — Besu / vote-stack operations.

import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { existsSync } from 'node:fs'

const HERE = path.dirname(fileURLToPath(import.meta.url))

const COMMANDS = {
  'init-network':            'init-network.mjs',
  'prepare-election':        'prepare-election.mjs',
  'start-election':          'start-election.mjs',
  'close-election-chain':    'close-election-chain.mjs',
  'finalize-election-chain': 'finalize-election-chain.mjs',
  'stop-election':           'stop-election.mjs',
  'archive-election':        'archive-election.mjs',
  'purge-election':          'purge-election.mjs',
  'check-election':          'check-election.mjs',
  'register-relayer-chain':  'register-relayer-chain.mjs',
  'bootstrap-node':          'bootstrap-node.mjs',
}

function help() {
  process.stdout.write([
    'pti ops blockchain — Besu chain operations',
    '',
    'Commands:',
    ...Object.keys(COMMANDS).sort().map((n) => `  ${n}`),
    '',
    'Run "pti ops blockchain <command> --help" for flags and modes.',
    '',
  ].join('\n'))
}

const [sub, ...rest] = process.argv.slice(2)
if (!sub || sub === '--help' || sub === '-h') { help(); process.exit(0) }
const tool = COMMANDS[sub]
if (!tool) { process.stderr.write(`[ERROR] unknown blockchain command: ${sub}\n`); help(); process.exit(2) }
const target = path.join(HERE, tool)
if (!existsSync(target)) { process.stderr.write(`[ERROR] missing: ${target}\n`); process.exit(5) }
const r = spawnSync(process.execPath, [...process.execArgv, target, ...rest], { stdio: 'inherit' })
process.exit(r.status ?? 1)

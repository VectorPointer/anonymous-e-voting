#!/usr/bin/env node
// pti ops ceremonies — DKG and tally orchestration.

import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { existsSync } from 'node:fs'

const HERE = path.dirname(fileURLToPath(import.meta.url))

const COMMANDS = {
  'start-dkg':              'start-dkg.mjs',
  'open-tally':             'open-tally.mjs',
  'join-dkg':               'join-dkg.mjs',
  'join-tally':             'join-tally.mjs',
  'import-dkg-artifact':    'import-dkg-artifact.mjs',
}

function help() {
  process.stdout.write([
    'pti ops ceremonies — DKG and tally ceremonies',
    '',
    'Commands:',
    ...Object.keys(COMMANDS).sort().map((n) => `  ${n}`),
    '',
  ].join('\n'))
}

const [sub, ...rest] = process.argv.slice(2)
if (!sub || sub === '--help' || sub === '-h') { help(); process.exit(0) }
const tool = COMMANDS[sub]
if (!tool) { process.stderr.write(`[ERROR] unknown ceremonies command: ${sub}\n`); help(); process.exit(2) }
const target = path.join(HERE, tool)
if (!existsSync(target)) { process.stderr.write(`[ERROR] missing: ${target}\n`); process.exit(5) }
const r = spawnSync(process.execPath, [...process.execArgv, target, ...rest], { stdio: 'inherit' })
process.exit(r.status ?? 1)

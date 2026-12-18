#!/usr/bin/env node
// pti ops network wireguard — WireGuard config artifacts.
//
// generate produces .conf and key files. Bringing the interface up/down is
// out of scope by design: use `sudo wg-quick up <conf>` or systemd.

import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { existsSync } from 'node:fs'

const HERE = path.dirname(fileURLToPath(import.meta.url))

const COMMANDS = {
  generate: 'generate.mjs',
  verify:   'verify.mjs',
}

function help() {
  process.stdout.write([
    'pti ops network wireguard — WireGuard artifacts',
    '',
    'Commands:',
    ...Object.keys(COMMANDS).sort().map((n) => `  ${n}`),
    '',
    'Note: this command DOES NOT bring the interface up. Use `sudo wg-quick up <conf>`.',
    '',
  ].join('\n'))
}

const [sub, ...rest] = process.argv.slice(2)
if (!sub || sub === '--help' || sub === '-h') { help(); process.exit(0) }
const tool = COMMANDS[sub]
if (!tool) { process.stderr.write(`[ERROR] unknown wireguard command: ${sub}\n`); help(); process.exit(2) }
const target = path.join(HERE, tool)
if (!existsSync(target)) { process.stderr.write(`[ERROR] missing: ${target}\n`); process.exit(5) }
const r = spawnSync(process.execPath, [...process.execArgv, target, ...rest], { stdio: 'inherit' })
process.exit(r.status ?? 1)

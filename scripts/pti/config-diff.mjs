#!/usr/bin/env node
// pti config-diff — diff two env config files, redacting secrets by default.
// Usage: pti config-diff --left <a.env> --right <b.env> [--show-secrets] [--json]

import { existsSync } from 'node:fs'
import path from 'node:path'

import { info, ok, error, setJsonMode, isJsonMode, STREAM } from './lib/log.mjs'
import { EXIT } from './lib/exit.mjs'
import { readEnvFile } from './lib/env-file.mjs'
import { redactValue } from './lib/redact.mjs'

function help() {
  process.stdout.write([
    'Usage: pti config-diff --left <a.env> --right <b.env> [--show-secrets] [--json]',
    '',
    'Diffs two .env-shaped config files. Secrets are redacted by default.',
    '',
  ].join('\n'))
}

function parseFlags(argv) {
  const flags = { left: null, right: null, showSecrets: false, json: false, help: false }
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]
    if (a === '--left' || a === '-l') flags.left = argv[++i]
    else if (a === '--right' || a === '-r') flags.right = argv[++i]
    else if (a === '--show-secrets') flags.showSecrets = true
    else if (a === '--json') flags.json = true
    else if (a === '--help' || a === '-h') flags.help = true
    else { error(`unknown flag: ${a}`); process.exit(EXIT.USAGE) }
  }
  return flags
}

function display(name, value, showSecrets) {
  if (showSecrets) return value
  return redactValue(name, value)
}

const flags = parseFlags(process.argv.slice(2))
if (flags.help) { help(); process.exit(EXIT.OK) }
setJsonMode(flags.json)

if (!flags.left || !flags.right) { error('--left and --right are required'); process.exit(EXIT.USAGE) }

const leftPath = path.resolve(flags.left)
const rightPath = path.resolve(flags.right)
for (const p of [leftPath, rightPath]) {
  if (!existsSync(p)) { error(`file not found: ${p}`); process.exit(EXIT.USAGE) }
}

const left = readEnvFile(leftPath)
const right = readEnvFile(rightPath)

const allKeys = new Set([...Object.keys(left), ...Object.keys(right)])
const added = []
const removed = []
const changed = []
const equal = []

for (const key of [...allKeys].sort()) {
  const a = left[key]
  const b = right[key]
  if (a === undefined && b !== undefined) added.push({ key, right: display(key, b, flags.showSecrets) })
  else if (a !== undefined && b === undefined) removed.push({ key, left: display(key, a, flags.showSecrets) })
  else if (a !== b) changed.push({ key, left: display(key, a, flags.showSecrets), right: display(key, b, flags.showSecrets) })
  else equal.push(key)
}

if (isJsonMode()) {
  process.stdout.write(JSON.stringify({ added, removed, changed, equalCount: equal.length }) + '\n')
  process.exit(added.length + removed.length + changed.length === 0 ? EXIT.OK : EXIT.VERIFY_DRIFT)
}

if (added.length) {
  STREAM.out.write(`\n+++ added in right: ${path.basename(rightPath)} (${added.length})\n`)
  for (const e of added) STREAM.out.write(`  + ${e.key}=${e.right}\n`)
}
if (removed.length) {
  STREAM.out.write(`\n--- removed (only in left: ${path.basename(leftPath)}) (${removed.length})\n`)
  for (const e of removed) STREAM.out.write(`  - ${e.key}=${e.left}\n`)
}
if (changed.length) {
  STREAM.out.write(`\n~~~ changed (${changed.length})\n`)
  for (const e of changed) STREAM.out.write(`  ~ ${e.key}: ${e.left} -> ${e.right}\n`)
}
info(`equal=${equal.length} added=${added.length} removed=${removed.length} changed=${changed.length}`)
if (added.length + removed.length + changed.length === 0) ok('files are equivalent')
process.exit(added.length + removed.length + changed.length === 0 ? EXIT.OK : EXIT.VERIFY_DRIFT)

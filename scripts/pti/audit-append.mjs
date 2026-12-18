#!/usr/bin/env node
// pti audit-append — append a single audit event to NDJSON sink with redaction.
// Usage: pti audit-append --file <ndjson> --command <name> --mode <mode> [--actor <user>]
//        [--result <ok|failed>] [--detail key=value ...] [--json]

import { appendFileSync, existsSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import os from 'node:os'

import { ok, error, setJsonMode, isJsonMode } from './lib/log.mjs'
import { EXIT } from './lib/exit.mjs'
import { redactValue } from './lib/redact.mjs'

function help() {
  process.stdout.write([
    'Usage: pti audit-append --file <ndjson> --command <name> --mode <mode>',
    '       [--actor <user>] [--result <ok|failed>] [--detail key=value ...] [--json]',
    '',
    'Appends a single hash-friendly event to the NDJSON audit sink. Detail values',
    'whose key matches secret patterns are redacted before being written.',
    '',
  ].join('\n'))
}

function parseFlags(argv) {
  const flags = {
    file: null, command: null, mode: null,
    actor: process.env.USER ?? 'unknown',
    host: os.hostname(),
    result: 'ok',
    details: {},
    json: false, help: false,
  }
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]
    if (a === '--file' || a === '-f') flags.file = argv[++i]
    else if (a === '--command') flags.command = argv[++i]
    else if (a === '--mode') flags.mode = argv[++i]
    else if (a === '--actor') flags.actor = argv[++i]
    else if (a === '--host') flags.host = argv[++i]
    else if (a === '--result') flags.result = argv[++i]
    else if (a === '--detail') {
      const kv = argv[++i] ?? ''
      const eq = kv.indexOf('=')
      if (eq < 0) { error(`--detail expects key=value, got: ${kv}`); process.exit(EXIT.USAGE) }
      const k = kv.slice(0, eq)
      const v = kv.slice(eq + 1)
      flags.details[k] = redactValue(k, v)
    }
    else if (a === '--json') flags.json = true
    else if (a === '--help' || a === '-h') flags.help = true
    else { error(`unknown flag: ${a}`); process.exit(EXIT.USAGE) }
  }
  return flags
}

const flags = parseFlags(process.argv.slice(2))
if (flags.help) { help(); process.exit(EXIT.OK) }
setJsonMode(flags.json)

for (const required of ['file', 'command', 'mode']) {
  if (!flags[required]) { error(`--${required} is required`); process.exit(EXIT.USAGE) }
}

const filePath = path.resolve(flags.file)
mkdirSync(path.dirname(filePath), { recursive: true })

const event = {
  ts: new Date().toISOString(),
  id: randomUUID(),
  actor: { user: flags.actor, host: flags.host },
  command: flags.command,
  mode: flags.mode,
  result: flags.result,
  details: flags.details,
}

try {
  appendFileSync(filePath, JSON.stringify(event) + '\n', { mode: 0o640 })
} catch (err) {
  error(`failed to append: ${err.message}`)
  process.exit(EXIT.APPLY_ERROR)
}

if (isJsonMode()) {
  process.stdout.write(JSON.stringify({ ok: true, file: filePath, id: event.id }) + '\n')
} else {
  ok(`appended event ${event.id} to ${filePath}`)
}
process.exit(EXIT.OK)

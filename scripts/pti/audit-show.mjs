#!/usr/bin/env node
// pti audit-show — read NDJSON audit trail, filter by --since, print as table or JSON.
// Usage: pti audit-show --file <ndjson> [--since 7d|2026-05-01] [--json]

import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { error, info, setJsonMode, isJsonMode, STREAM } from './lib/log.mjs'
import { EXIT } from './lib/exit.mjs'

function help() {
  process.stdout.write([
    'Usage: pti audit-show --file <ndjson> [--since <duration|date>] [--json]',
    '',
    'Reads an NDJSON audit log (one event per line) and prints filtered events.',
    'Duration: e.g. 1h, 24h, 7d, 30d.  Date: ISO 8601 (2026-05-01 or full).',
    '',
  ].join('\n'))
}

function parseSince(value) {
  if (!value) return null
  const m = value.match(/^(\d+)([hd])$/)
  if (m) {
    const n = Number(m[1])
    const ms = m[2] === 'h' ? n * 3600_000 : n * 86_400_000
    return new Date(Date.now() - ms)
  }
  const d = new Date(value)
  if (Number.isNaN(d.valueOf())) {
    error(`invalid --since: ${value}`)
    process.exit(EXIT.USAGE)
  }
  return d
}

function parseFlags(argv) {
  const flags = { file: null, since: null, json: false, help: false }
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]
    if (a === '--file' || a === '-f') flags.file = argv[++i]
    else if (a === '--since') flags.since = argv[++i]
    else if (a === '--json') flags.json = true
    else if (a === '--help' || a === '-h') flags.help = true
    else { error(`unknown flag: ${a}`); process.exit(EXIT.USAGE) }
  }
  return flags
}

const flags = parseFlags(process.argv.slice(2))
if (flags.help) { help(); process.exit(EXIT.OK) }
setJsonMode(flags.json)

if (!flags.file) { error('--file is required'); process.exit(EXIT.USAGE) }
const filePath = path.resolve(flags.file)
if (!existsSync(filePath)) { error(`file not found: ${filePath}`); process.exit(EXIT.USAGE) }

const since = parseSince(flags.since)
const lines = readFileSync(filePath, 'utf8').split(/\r?\n/).filter(Boolean)

const events = []
let parseErrors = 0
for (const line of lines) {
  try {
    const ev = JSON.parse(line)
    if (since) {
      const ts = new Date(ev.ts ?? 0)
      if (Number.isNaN(ts.valueOf()) || ts < since) continue
    }
    events.push(ev)
  } catch {
    parseErrors += 1
  }
}

if (isJsonMode()) {
  process.stdout.write(JSON.stringify({ count: events.length, parseErrors, events }) + '\n')
  process.exit(EXIT.OK)
}

if (events.length === 0) {
  info('no events match the filter')
  process.exit(EXIT.OK)
}

STREAM.out.write(`ts                                actor              command                          mode               result\n`)
STREAM.out.write(`--                                -----              -------                          ----               ------\n`)
for (const ev of events) {
  const ts = String(ev.ts ?? '').padEnd(33)
  const actor = String(ev.actor?.user ?? ev.actor?.service ?? '-').padEnd(18)
  const cmd = String(ev.command ?? '-').slice(0, 32).padEnd(33)
  const mode = String(ev.mode ?? '-').padEnd(18)
  const res = String(ev.result ?? '-')
  STREAM.out.write(`${ts}${actor}${cmd}${mode}${res}\n`)
}
info(`${events.length} event(s)${parseErrors ? `, ${parseErrors} unparseable line(s)` : ''}`)
process.exit(EXIT.OK)

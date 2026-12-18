#!/usr/bin/env node
// pti config-validate — load a config file, run schema checks, report issues.
// Usage: pti config-validate --config <file> [--mode <mode>] [--allow-placeholders] [--json]

import { existsSync } from 'node:fs'
import path from 'node:path'

import { info, ok, error, warn, setJsonMode, isJsonMode } from './lib/log.mjs'
import { EXIT } from './lib/exit.mjs'
import { readEnvFile } from './lib/env-file.mjs'
import { validate, MODES } from './lib/schema.mjs'

function help() {
  process.stdout.write([
    'Usage: pti config-validate --config <file> [--mode <mode>] [--allow-placeholders] [--json]',
    '',
    `Modes: ${MODES.join(', ')}`,
    'Validates a config file against the schema for its (or the given) mode.',
    'Exit codes: 0 ok, 3 validation, 2 usage.',
    '',
  ].join('\n'))
}

function parseFlags(argv) {
  const flags = { config: null, mode: null, allowPlaceholders: null, json: false, help: false }
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]
    if (a === '--config') flags.config = argv[++i]
    else if (a === '--mode') flags.mode = argv[++i]
    else if (a === '--allow-placeholders') flags.allowPlaceholders = true
    else if (a === '--no-allow-placeholders') flags.allowPlaceholders = false
    else if (a === '--json') flags.json = true
    else if (a === '--help' || a === '-h') flags.help = true
    else { error(`unknown flag: ${a}`); process.exit(EXIT.USAGE) }
  }
  return flags
}

const flags = parseFlags(process.argv.slice(2))
if (flags.help) { help(); process.exit(EXIT.OK) }
setJsonMode(flags.json)

if (!flags.config) { error('--config is required'); process.exit(EXIT.USAGE) }
const configPath = path.resolve(flags.config)
if (!existsSync(configPath)) { error(`config file not found: ${configPath}`); process.exit(EXIT.USAGE) }

let env
try {
  env = readEnvFile(configPath)
} catch (err) {
  error(`failed to parse: ${err.message}`)
  process.exit(EXIT.VALIDATION)
}

const result = validate(env, { mode: flags.mode, allowPlaceholders: flags.allowPlaceholders ?? undefined })

if (isJsonMode()) {
  process.stdout.write(JSON.stringify({ ok: result.ok, mode: result.mode ?? null, issues: result.issues }) + '\n')
  process.exit(result.ok ? EXIT.OK : EXIT.VALIDATION)
}

if (result.ok) {
  ok(`config valid for mode=${result.mode}`)
  process.exit(EXIT.OK)
}

info(`mode: ${result.mode ?? '(unknown)'}`)
for (const issue of result.issues) {
  warn(`${issue.key}: ${issue.message}`)
}
error(`${result.issues.length} issue(s) found in ${configPath}`)
process.exit(EXIT.VALIDATION)

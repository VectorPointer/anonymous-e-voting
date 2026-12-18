#!/usr/bin/env node
// pti config-init — write a sample config file for a given mode.
// Usage: pti config-init --mode <mode> --output <path> [--force]

import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { info, ok, error } from './lib/log.mjs'
import { EXIT } from './lib/exit.mjs'
import { MODES, SCHEMA_BY_MODE } from './lib/schema.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

const SAMPLE_BY_MODE = {
  'development-local': 'config/examples/development.local.env.example',
  'production-isego': 'config/examples/ops.isego.env.example',
  'external-operator': 'config/examples/external.company.env.example',
  audit: 'config/examples/audit.env.example',
}

function placeholderForKind(kind) {
  if (kind === 'int' || kind === 'optionalInt') return 'REPLACE_ME_INT'
  if (kind === 'absPath') return '/absolute/path/to/PTI-Project/.local/state'
  if (kind === 'url') return 'https://replace-me.example.com'
  if (kind === 'wsurl') return 'wss://replace-me.example.com'
  if (kind === 'ipv4') return '10.10.0.254'
  if (kind === 'cidr') return '10.10.0.0/24'
  if (kind === 'bool') return '0'
  if (kind === 'csv') return 'REPLACE_ME_A,REPLACE_ME_B'
  if (kind.startsWith('enum:')) return kind.slice('enum:'.length).split('|')[0]
  return 'REPLACE_ME'
}

function help() {
  process.stdout.write([
    'Usage: pti config-init --mode <mode> --output <path> [--force]',
    '',
    `Modes: ${MODES.join(', ')}`,
    'Writes a starter config file derived from the bundled example for that mode.',
    'For modes without a packaged sample (ci, staging) emits a minimal stub.',
    '',
  ].join('\n'))
}

function parseFlags(argv) {
  const flags = { mode: null, output: null, force: false, help: false }
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]
    if (a === '--mode') flags.mode = argv[++i]
    else if (a === '--output' || a === '-o') flags.output = argv[++i]
    else if (a === '--force') flags.force = true
    else if (a === '--help' || a === '-h') flags.help = true
    else { error(`unknown flag: ${a}`); process.exit(EXIT.USAGE) }
  }
  return flags
}

function buildStub(mode) {
  const schema = SCHEMA_BY_MODE[mode]
  const lines = [
    `# pti config stub for mode=${mode}`,
    `# Replace REPLACE_ME values before use. Run: pti config-validate --config <this file>`,
    '',
  ]

  for (const [key, spec] of Object.entries(schema.required)) {
    lines.push(`${key}=${key === 'PTI_MODE' ? mode : placeholderForKind(spec.kind)}`)
  }
  lines.push('')
  return lines.join('\n')
}

const flags = parseFlags(process.argv.slice(2))
if (flags.help) { help(); process.exit(EXIT.OK) }
if (!flags.mode || !MODES.includes(flags.mode)) {
  error(`--mode is required and must be one of ${MODES.join(', ')}`)
  process.exit(EXIT.USAGE)
}
if (!flags.output) { error('--output is required'); process.exit(EXIT.USAGE) }

const outputAbs = path.resolve(flags.output)
if (existsSync(outputAbs) && !flags.force) {
  error(`output file already exists: ${outputAbs} (use --force to overwrite)`)
  process.exit(EXIT.PLAN_REJECTED)
}

mkdirSync(path.dirname(outputAbs), { recursive: true })

const sample = SAMPLE_BY_MODE[flags.mode]
if (sample) {
  const samplePath = path.join(ROOT, sample)
  if (!existsSync(samplePath)) {
    error(`bundled sample missing: ${samplePath}`)
    process.exit(EXIT.APPLY_ERROR)
  }
  copyFileSync(samplePath, outputAbs)
  info(`copied bundled sample: ${sample}`)
} else {
  writeFileSync(outputAbs, buildStub(flags.mode), { mode: 0o600 })
  info(`wrote minimal stub for mode=${flags.mode}`)
}

ok(`config written: ${outputAbs}`)
ok('next: pti config-validate --config ' + outputAbs)
process.exit(EXIT.OK)

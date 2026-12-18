#!/usr/bin/env node
// pti doctor — environment diagnostic. No side effects. Reports go/no-go.

import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { info, ok, warn, error, setJsonMode, isJsonMode } from './lib/log.mjs'
import { EXIT } from './lib/exit.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

function parseFlags(argv) {
  const flags = { json: false, mode: null, help: false }
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]
    if (a === '--json') flags.json = true
    else if (a === '--mode') flags.mode = argv[++i]
    else if (a === '--help' || a === '-h') flags.help = true
    else { error(`unknown flag: ${a}`); process.exit(EXIT.USAGE) }
  }
  return flags
}

function help() {
  process.stdout.write([
    'Usage: pti doctor [--mode <mode>] [--json]',
    '',
    'Reports whether the local environment can run pti operations.',
    'Checks: Node version, npm, docker, git, workspace layout, key configs.',
    '',
  ].join('\n'))
}

function which(cmd) {
  const r = spawnSync(process.platform === 'win32' ? 'where' : 'which', [cmd], { stdio: 'pipe' })
  return r.status === 0
}

function readMajor(versionStr) {
  const m = String(versionStr).match(/^v?(\d+)/)
  return m ? Number(m[1]) : null
}

function commandVersion(cmd, args = ['--version']) {
  const r = spawnSync(cmd, args, { stdio: 'pipe' })
  if (r.status !== 0) return null
  return String(r.stdout || r.stderr || '').trim().split('\n')[0]
}

const checks = []
function add(level, name, message, extra) {
  checks.push({ level, name, message, ...(extra ?? {}) })
}

const WORKSPACE_PATHS = [
  'Backend',
  'Blockchain',
  'Blockchain/Relayer',
  'CA',
  'Ceremonies',
  'Ceremonies/TrusteeRouter',
  'Ceremonies/Trustees',
  'Circuit-ZK',
  'Circuit-ZK/crypto-core',
  'Frontend',
  'Shared',
  'Shared/cli',
  'Shared/ui',
  'config',
  'scripts',
]

function run() {
  const required = readFileSync(path.join(ROOT, '.nvmrc'), 'utf8').trim()
  const requiredMajor = readMajor(required)
  const currentMajor = readMajor(process.versions.node)
  if (requiredMajor !== currentMajor) {
    add('error', 'node', `Node v${process.versions.node} != .nvmrc v${required}`)
  } else {
    add('ok', 'node', `Node v${process.versions.node}`)
  }

  if (which('npm')) add('ok', 'npm', commandVersion('npm') ?? 'present')
  else add('error', 'npm', 'not found in PATH')

  if (which('git')) add('ok', 'git', commandVersion('git') ?? 'present')
  else add('error', 'git', 'not found in PATH')

  if (which('docker')) {
    const v = commandVersion('docker')
    const psR = spawnSync('docker', ['info'], { stdio: 'pipe' })
    if (psR.status === 0) add('ok', 'docker', v ?? 'present')
    else {
      const detail = String(psR.stderr || psR.stdout || '').trim().split('\n')[0]
      const hint = detail && /permission denied/i.test(detail)
        ? 'permission denied; open a new login shell after docker group setup'
        : 'daemon not reachable; start Docker or run scripts/bootstrap-host.sh --yes'
      add('warn', 'docker', `${v ?? 'present'} but ${hint}`)
    }
  } else {
    add('warn', 'docker', 'not found in PATH (required for blockchain dev)')
  }

  for (const dir of WORKSPACE_PATHS) {
    const p = path.join(ROOT, dir)
    if (existsSync(p)) add('ok', `workspace:${dir}`, p)
    else add('error', `workspace:${dir}`, `missing: ${p}`)
  }

  for (const sample of [
    'config/examples/development.local.env.example',
    'config/examples/ops.isego.env.example',
    'config/examples/external.company.env.example',
    'config/examples/external.auditor.env.example',
    'config/examples/audit.env.example',
  ]) {
    const p = path.join(ROOT, sample)
    if (existsSync(p)) add('ok', `sample:${sample}`, 'present')
    else add('warn', `sample:${sample}`, 'missing')
  }
}

const flags = parseFlags(process.argv.slice(2))
if (flags.help) { help(); process.exit(EXIT.OK) }
setJsonMode(flags.json)

run()

let errors = 0
let warnings = 0
for (const c of checks) {
  if (c.level === 'error') errors += 1
  else if (c.level === 'warn') warnings += 1
}

if (isJsonMode()) {
  process.stdout.write(JSON.stringify({ ok: errors === 0, errors, warnings, checks }) + '\n')
} else {
  for (const c of checks) {
    if (c.level === 'ok') ok(`${c.name}: ${c.message}`)
    else if (c.level === 'warn') warn(`${c.name}: ${c.message}`)
    else error(`${c.name}: ${c.message}`)
  }
  info(`Result: ${errors} error(s), ${warnings} warning(s)`)
}

process.exit(errors === 0 ? EXIT.OK : EXIT.VALIDATION)

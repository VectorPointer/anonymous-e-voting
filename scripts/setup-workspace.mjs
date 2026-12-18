#!/usr/bin/env node
// Workspace setup orchestrator: single entry point for `npm run setup` and
// `npm run setup:smoke` so both modes share the same workspace enumeration.

import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function info(message) { process.stdout.write(`[INFO] ${message}\n`) }
function ok(message) { process.stdout.write(`[OK] ${message}\n`) }
function error(message) { process.stderr.write(`[ERROR] ${message}\n`) }

function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'))
}

function parse(argv) {
  const flags = { smoke: false, help: false }
  for (const arg of argv) {
    if (arg === '--smoke') flags.smoke = true
    else if (arg === '--help' || arg === '-h') flags.help = true
    else throw new Error(`unknown flag: ${arg}`)
  }
  return flags
}

function help() {
  process.stdout.write([
    'Usage:',
    '  node scripts/setup-workspace.mjs [--smoke]',
    '',
    'Examples:',
    '  npm run setup',
    '  npm run setup:smoke',
    '',
  ].join('\n'))
}

function npmCommand() {
  if (process.env.npm_execpath) return [process.execPath, [process.env.npm_execpath]]
  return [process.platform === 'win32' ? 'npm.cmd' : 'npm', []]
}

function runNpm(args) {
  const [command, prefix] = npmCommand()
  const result = spawnSync(command, [...prefix, ...args], { cwd: ROOT, stdio: 'inherit', env: process.env })
  if (result.error) throw result.error
  return result.status ?? 1
}

function workspaceEntries() {
  const pkg = readJson(path.join(ROOT, 'package.json'))
  return (pkg.workspaces ?? []).map((ws) => {
    const packageFile = path.join(ROOT, ws, 'package.json')
    if (!existsSync(packageFile)) return { path: ws, missing: true }
    const workspacePkg = readJson(packageFile)
    return {
      path: ws,
      name: workspacePkg.name ?? ws,
      hasSetup: Boolean(workspacePkg.scripts?.setup),
    }
  })
}

function smoke() {
  const rootPkg = path.join(ROOT, 'package.json')
  if (!existsSync(rootPkg)) {
    error(`package.json not found at ${rootPkg}`)
    return 1
  }

  ok(`Node ${process.version}`)
  const [npmBin, npmPrefix] = npmCommand()
  const npmVersion = spawnSync(npmBin, [...npmPrefix, '--version'], { cwd: ROOT, stdio: 'pipe' })
  if (npmVersion.status !== 0) {
    error('npm is not available')
    return 1
  }
  ok(`npm ${String(npmVersion.stdout).trim()}`)

  let failures = 0
  for (const ws of workspaceEntries()) {
    if (ws.missing) {
      error(`workspace missing: ${ws.path}`)
      failures += 1
      continue
    }
    const marker = ws.hasSetup ? 'setup script present' : 'no setup script, skipped by --if-present'
    ok(`${ws.name} (${ws.path}): ${marker}`)
  }
  return failures === 0 ? 0 : 1
}

let flags
try {
  flags = parse(process.argv.slice(2))
} catch (e) {
  error(e.message)
  help()
  process.exit(2)
}
if (flags.help) { help(); process.exit(0) }
if (flags.smoke) process.exit(smoke())

info('Installing workspace dependencies...')
const installStatus = runNpm(['install', '--no-audit', '--no-fund'])
if (installStatus !== 0) process.exit(installStatus)

info('Running module setup scripts...')
process.exit(runNpm(['run', '--workspaces', '--if-present', 'setup']))

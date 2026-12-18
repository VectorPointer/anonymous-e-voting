// Localhost demo preflight checks. This is the single source of truth for
// environment requirements used by both `doctor` and executable steps.

import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { loadScenario } from './scenario.mjs'

export const REQUIRED_CLI = ['npm', 'jq', 'curl', 'openssl']
export const REQUIRED_DOCKER_IMAGES = ['postgres:17-alpine']
export const REQUIRED_PORTS = [3000, 8545, 30301, 30302, 30303, 30304, 30305, 30306]

export const REQUIRED_WORKSPACES = [
  'Backend',
  'CA',
  'Frontend',
  'Blockchain/Relayer',
  'Ceremonies',
  'Blockchain',
]

export const START_SERVICE_WORKSPACES = [
  'Backend',
  'CA',
  'Blockchain/Relayer',
]

export function ok(name, message) { return { level: 'ok', name, message } }
export function warn(name, message) { return { level: 'warn', name, message } }
export function error(name, message) { return { level: 'error', name, message } }

export function summarizeChecks(checks) {
  let errors = 0
  let warnings = 0
  for (const c of checks) {
    if (c.level === 'error') errors += 1
    else if (c.level === 'warn') warnings += 1
  }
  return { ok: errors === 0, errors, warnings }
}

export function firstError(checks) {
  return checks.find((c) => c.level === 'error') ?? null
}

function which(cmd) {
  const r = spawnSync(process.platform === 'win32' ? 'where' : 'which', [cmd], { stdio: 'pipe' })
  return r.status === 0
}

function dockerFailureHint(result) {
  const detail = String(result.stderr || result.stdout || '').trim().split('\n')[0]
  if (detail && /permission denied/i.test(detail)) {
    return 'permission denied — open a new login shell after bootstrap'
  }
  return 'daemon not reachable — run scripts/bootstrap-host.sh --yes'
}

async function portFree(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const s = net.createServer()
    s.once('error', () => resolve(false))
    s.once('listening', () => s.close(() => resolve(true)))
    s.listen(port, host)
  })
}

export function checkNode(repoRoot) {
  const required = readFileSync(path.join(repoRoot, '.nvmrc'), 'utf8').trim()
  const reqMajor = Number(required.match(/^v?(\d+)/)?.[1])
  const curMajor = Number(process.versions.node.split('.')[0])
  if (reqMajor === curMajor) return [ok('node', `v${process.versions.node}`)]
  return [error('node', `v${process.versions.node} != .nvmrc v${required}`)]
}

export function checkCli(commands = REQUIRED_CLI) {
  return commands.map((cmd) => which(cmd)
    ? ok(`cli:${cmd}`, 'present')
    : error(`cli:${cmd}`, 'not found in PATH'))
}

export function checkDocker({ requireImages = true } = {}) {
  if (!which('docker')) return [error('docker', 'not found in PATH')]

  const checks = []
  const docker = spawnSync('docker', ['info'], { stdio: 'pipe' })
  if (docker.status !== 0) return [error('docker', dockerFailureHint(docker))]

  checks.push(ok('docker', 'daemon reachable'))
  if (!requireImages) return checks

  for (const image of REQUIRED_DOCKER_IMAGES) {
    const imageCheck = spawnSync('docker', ['image', 'inspect', image], { stdio: 'ignore' })
    checks.push(imageCheck.status === 0
      ? ok(`docker-image:${image}`, 'available locally')
      : error(`docker-image:${image}`, 'missing — run scripts/bootstrap-host.sh --yes'))
  }
  return checks
}

export function checkWorkspaceLinks(repoRoot, workspaceDirs = REQUIRED_WORKSPACES) {
  const checks = []
  for (const dir of workspaceDirs) {
    const packageJson = path.join(repoRoot, dir, 'package.json')
    if (!existsSync(packageJson)) {
      checks.push(error(`deps:${dir}`, `workspace missing at ${dir}`))
      continue
    }

    const pkg = JSON.parse(readFileSync(packageJson, 'utf8'))
    if (!pkg.name) {
      checks.push(error(`deps:${dir}`, `package name missing in ${dir}/package.json`))
      continue
    }

    const workspaceLink = path.join(repoRoot, 'node_modules', pkg.name)
    checks.push(existsSync(workspaceLink)
      ? ok(`deps:${dir}`, `workspace linked at node_modules/${pkg.name}`)
      : error(`deps:${dir}`, `${pkg.name} not installed — run \`npm install\` at workspace root`))
  }
  return checks
}

export function checkScenario(repoRoot, scenarioName) {
  try {
    const scenario = loadScenario(repoRoot, scenarioName)
    return { scenario, checks: [ok(`scenario:${scenarioName}`, 'parsed and validated')] }
  } catch (e) {
    return { scenario: null, checks: [error(`scenario:${scenarioName}`, e.message)] }
  }
}

export async function checkPorts(ports = REQUIRED_PORTS) {
  const checks = []
  for (const port of ports) {
    checks.push(await portFree(port)
      ? ok(`port:${port}`, 'free')
      : warn(`port:${port}`, 'in use — stop conflicting service before run'))
  }
  return checks
}

// checkDeps: when false, skip workspace-link checks (used by the `run`
// orchestrator, which defers dep installation to the setup-workspace step).
export async function runDoctorPreflight({ repoRoot, scenarioName, checkDeps = true }) {
  const checks = [
    ...checkNode(repoRoot),
    ...checkCli(),
    ...checkDocker({ requireImages: true }),
    ...(checkDeps ? checkWorkspaceLinks(repoRoot) : []),
  ]
  const scenarioResult = checkScenario(repoRoot, scenarioName)
  checks.push(...scenarioResult.checks)
  if (scenarioResult.scenario) checks.push(...await checkPorts())
  return checks
}

export function checkStartServicesPreflight(repoRoot) {
  return [
    ...checkDocker({ requireImages: true }),
    ...checkWorkspaceLinks(repoRoot, START_SERVICE_WORKSPACES),
  ]
}

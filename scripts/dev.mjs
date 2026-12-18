#!/usr/bin/env node
// Unified dev CLI — replaces dev.sh, run-all-workspaces.mjs, workspace-docker.mjs
// and pti dev (service supervisor).
//
// From repo root:
//   dev.mjs up [--docker] [--host [IP]]      start full stack (native or Docker)
//   dev.mjs down [--docker]                  stop full stack
//   dev.mjs start <svc...>                   start specific services
//   dev.mjs stop  <svc...>                   stop specific services
//   dev.mjs restart <svc...>                 restart specific services
//   dev.mjs status [svc...]                  show status
//   dev.mjs logs   [svc...]                  tail logs
//   dev.mjs clean  [--yes]                   stop everything + remove docker state
//   dev.mjs check                            run static repo checks
//   dev.mjs run <script> [-- args...]        run npm script across all workspaces
//
// From a workspace dir (called by workspace package.json scripts):
//   dev.mjs docker <build|up|down|logs|db:up|db:down>

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(SCRIPT_DIR, '..')
const DEPLOY_COMPOSE = path.join(ROOT, 'docker', 'deploy.compose.yml')
const DEPLOY_PROJECT = path.basename(ROOT).toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'isego'

// All services managed by this CLI. The 4 "stack" services are started by
// default with `up`; the rest require explicit naming.
const SERVICES = {
  backend:        'Backend/dev.sh',
  ca:             'CA/dev.sh',
  frontend:       'Frontend/dev.sh',
  relayer:        'Blockchain/Relayer/dev.sh',
  'trustee-router': 'Ceremonies/TrusteeRouter/dev.sh',
  trustees:       'Ceremonies/Trustees/dev.sh',
  blockchain:     'Blockchain/dev.sh',
  'circuit-zk':   'Circuit-ZK/dev.sh',
}
const STACK_SERVICES = ['backend', 'ca', 'frontend', 'relayer']

const DOCKER_ACTIONS = {
  build:     ['build'],
  up:        ['up', '-d'],
  down:      ['down'],
  logs:      ['logs', '-f'],
  status:    ['ps'],
  'db:up':   ['up', '-d', 'postgres'],
  'db:down': ['stop', 'postgres'],
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function info(msg) { process.stdout.write(`[INFO] ${msg}\n`) }
function ok(msg)   { process.stdout.write(`[OK]   ${msg}\n`) }
function die(msg)  { process.stderr.write(`[ERROR] ${msg}\n`); process.exit(1) }

function spawn(cmd, args, { cwd = ROOT, env = process.env, stdio = 'inherit', ignoreFailure = false } = {}) {
  const r = spawnSync(cmd, args, { cwd, stdio, env })
  if (r.error) throw r.error
  if (!ignoreFailure && (r.status ?? 1) !== 0) process.exit(r.status ?? 1)
  return r.status ?? 1
}

// ── Service management ────────────────────────────────────────────────────────

function resolveServices(names) {
  if (names.length === 1 && names[0] === 'all') return Object.keys(SERVICES)
  for (const n of names) {
    if (!(n in SERVICES)) die(`unknown service: ${n}. Valid: all, ${Object.keys(SERVICES).join(', ')}`)
  }
  return names.length ? names : STACK_SERVICES
}

function serviceAction(action, names) {
  const svcs = resolveServices(names)
  for (const svc of svcs) {
    const script = path.join(ROOT, SERVICES[svc])
    if (!existsSync(script)) { info(`skipping ${svc}: no dev.sh`); continue }
    info(`${action} ${svc}`)
    spawn('bash', [script, action], { ignoreFailure: true })
  }
}

// ── Workspace discovery ───────────────────────────────────────────────────────

function getWorkspaces() {
  const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
  return (Array.isArray(pkg.workspaces) ? pkg.workspaces : [])
    .filter(ws => existsSync(path.join(ROOT, ws, 'package.json')))
}

function findComposeFile(dir) {
  for (const f of ['docker-compose.yml', 'docker-compose.yaml', 'compose.yml', 'compose.yaml']) {
    if (existsSync(path.join(dir, f))) return f
  }
  return null
}

// ── run <script> across all workspaces ───────────────────────────────────────

function runAll(script, extraArgs) {
  if (!script) die('Usage: dev.mjs run <script> [-- args...]')
  const selected = getWorkspaces().filter(ws => {
    const pkg = JSON.parse(readFileSync(path.join(ROOT, ws, 'package.json'), 'utf8'))
    if (!(script in (pkg.scripts ?? {}))) return false
    if (script.startsWith('docker:') && !findComposeFile(path.join(ROOT, ws))) {
      info(`Skipping ${pkg.name}: no Docker Compose file`)
      return false
    }
    return true
  })
  if (selected.length === 0) die(`No matching workspaces for script "${script}"`)
  let failures = 0
  for (const ws of selected) {
    const pkg = JSON.parse(readFileSync(path.join(ROOT, ws, 'package.json'), 'utf8'))
    process.stdout.write(`\n[workspace] ${pkg.name} (${ws})\n`)
    const args = ['run', '--workspace', pkg.name, script, ...(extraArgs.length ? ['--', ...extraArgs] : [])]
    if (spawn('npm', args, { ignoreFailure: true }) !== 0) failures++
  }
  process.exit(failures === 0 ? 0 : 1)
}

// ── docker <action> in current workspace ─────────────────────────────────────

function dockerInWorkspace(action) {
  if (!(action in DOCKER_ACTIONS)) {
    die(`Unknown docker action "${action}". Valid: ${Object.keys(DOCKER_ACTIONS).join(', ')}`)
  }
  const wsDir = process.cwd()
  if ((action === 'build' || action === 'up') && existsSync(path.join(wsDir, 'scripts', 'render-compose.mjs'))) {
    spawn(process.execPath, [path.join(wsDir, 'scripts', 'render-compose.mjs')], { cwd: wsDir })
  }
  const composeFile = findComposeFile(wsDir)
  if (!composeFile) { info('No Docker Compose file found. Skipping.'); process.exit(0) }
  const r = spawnSync('docker', ['compose', '-f', composeFile, ...DOCKER_ACTIONS[action]], {
    cwd: wsDir, stdio: 'inherit', env: { ...process.env, COMPOSE_BAKE: 'false' },
  })
  if (r.error) throw r.error
  process.exit(r.status ?? 1)
}

// ── LAN IP detection ──────────────────────────────────────────────────────────

function detectLanIp() {
  for (const addrs of Object.values(os.networkInterfaces())) {
    for (const a of addrs ?? []) {
      if (a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')) return a.address
    }
  }
  return null
}

// ── TLS cert generation ───────────────────────────────────────────────────────

function openssl(args) {
  const r = spawnSync('openssl', args, { stdio: ['pipe', 'pipe', 'pipe'] })
  if (r.error) throw r.error
  if ((r.status ?? 1) !== 0) {
    process.stderr.write(r.stderr)
    process.exit(r.status ?? 1)
  }
}

function ensureTls(ip) {
  const dir = path.join(ROOT, '.cache', 'dev-https')
  mkdirSync(dir, { recursive: true })
  const caKey = path.join(dir, 'root-ca.key'), caCert = path.join(dir, 'root-ca.crt')
  const srvKey = path.join(dir, 'server.key'), srvCert = path.join(dir, 'server.crt')
  const srvCsr = path.join(dir, 'server.csr'), srvExt = path.join(dir, 'server.ext')
  const ipFile = path.join(dir, 'lan-ip.txt')
  if (!existsSync(caKey)) {
    info('Generating root CA...')
    openssl(['genrsa', '-out', caKey, '2048'])
    openssl(['req', '-x509', '-new', '-nodes', '-key', caKey, '-sha256', '-days', '3650', '-out', caCert, '-subj', '/CN=ISEGO Dev CA'])
    ok(`Root CA: ${caCert}`)
  }
  const storedIp = existsSync(ipFile) ? readFileSync(ipFile, 'utf8').trim() : ''
  if (!existsSync(srvCert) || storedIp !== ip) {
    info(`Generating server cert for ${ip}...`)
    openssl(['genrsa', '-out', srvKey, '2048'])
    openssl(['req', '-new', '-key', srvKey, '-out', srvCsr, '-subj', `/CN=${ip}`])
    const isNumericIp = /^\d+\.\d+\.\d+\.\d+$/.test(ip)
    const san = [isNumericIp ? `IP:${ip}` : `DNS:${ip}`, 'IP:127.0.0.1', 'DNS:localhost']
    writeFileSync(srvExt, `subjectAltName=${[...new Set(san)].join(',')}\nextendedKeyUsage=serverAuth\nkeyUsage=digitalSignature,keyEncipherment\n`)
    openssl(['x509', '-req', '-in', srvCsr, '-CA', caCert, '-CAkey', caKey, '-CAcreateserial', '-out', srvCert, '-days', '825', '-sha256', '-extfile', srvExt])
    writeFileSync(ipFile, ip)
    ok(`Server cert ready for ${ip}`)
  }
  return dir
}

// ── Docker deploy (full stack) ────────────────────────────────────────────────

function deployDockerUp(hostMode, hostIp) {
  let ip = hostIp
  if (hostMode && !ip) {
    ip = detectLanIp()
    if (!ip) die('Could not detect LAN IP. Pass it explicitly: dev.mjs up --host 192.168.x.x')
    ok(`LAN IP: ${ip}`)
  }
  ip ??= 'localhost'
  const tlsDir = ensureTls(ip)
  if (hostMode) { ok(`Install on device: ${tlsDir}/root-ca.crt`); ok(`Access at: https://${ip}:5173`) }
  const r = spawnSync('docker', ['compose', '-p', DEPLOY_PROJECT, '-f', DEPLOY_COMPOSE, 'up', '-d', '--build'], {
    cwd: ROOT, stdio: 'inherit',
    env: { ...process.env, COMPOSE_BAKE: 'false', LAN_IP: ip, DEPLOY_TLS_DIR: tlsDir },
  })
  if (r.error) throw r.error
  process.exit(r.status ?? 1)
}

function deployDockerDown() {
  spawn('docker', ['compose', '-p', DEPLOY_PROJECT, '-f', DEPLOY_COMPOSE, 'down'],
    { env: { ...process.env, COMPOSE_BAKE: 'false' } })
}

function deployDockerLogs(services) {
  spawn('docker', ['compose', '-p', DEPLOY_PROJECT, '-f', DEPLOY_COMPOSE, 'logs', '-f', ...services],
    { env: { ...process.env, COMPOSE_BAKE: 'false' } })
}

// ── Main ──────────────────────────────────────────────────────────────────────

const [,, cmd, ...args] = process.argv

switch (cmd) {
  case 'start':
    serviceAction('start', args)
    break

  case 'stop':
    serviceAction('stop', args)
    break

  case 'restart':
    serviceAction('restart', args)
    break

  case 'status':
    serviceAction('status', args)
    break

  case 'logs':
    if (args[0] === '--docker') deployDockerLogs(args.slice(1))
    else serviceAction('logs', args)
    break

  case 'up': {
    let docker = false, hostMode = false, hostIp = null
    const services = []
    for (let i = 0; i < args.length; i++) {
      if (args[i] === '--docker') docker = true
      else if (args[i] === '--host') {
        docker = true; hostMode = true
        if (args[i + 1] && !args[i + 1].startsWith('-')) hostIp = args[++i]
      } else services.push(args[i])
    }
    if (docker) deployDockerUp(hostMode, hostIp)
    else serviceAction('start', services)
    break
  }

  case 'down':
    if (args[0] === '--docker') deployDockerDown()
    else serviceAction('stop', args.filter(a => a !== '--docker'))
    break

  case 'clean': {
    const yes = args.includes('--yes')
    if (!yes) die('refusing to clean without --yes')
    spawn('bash', [path.join(ROOT, 'scripts', 'clean-all.sh'), ...args])
    break
  }

  case 'check':
    spawn('bash', [path.join(ROOT, 'scripts', 'tooling-check.sh')])
    break

  case 'run': {
    const sep = args.indexOf('--')
    runAll(args[0], sep >= 0 ? args.slice(sep + 1) : [])
    break
  }

  case 'docker':
    dockerInWorkspace(args[0])
    break

  case '--help':
  case '-h':
  default: {
    const out = cmd === '--help' || cmd === '-h' ? process.stdout : process.stderr
    out.write([
      'Usage: pti dev <command> [options]',
      '',
      'Service management:',
      '  start|stop|restart <svc...>          manage specific services',
      '  status|logs [svc...]                 inspect services',
      '  up [--docker] [--host [IP]]          start full stack',
      '  down [--docker]                      stop full stack',
      '  clean [--config <file>] [--include-env] --yes',
      '                                       stop all + remove local state',
      '  check                                run static repo checks',
      '',
      `Services: all, ${Object.keys(SERVICES).join(', ')}`,
      '',
      'Workspace tools:',
      '  run <script> [-- args...]            run npm script across all workspaces',
      '  docker <build|up|down|logs|db:up|db:down>  docker compose in current workspace',
      '',
    ].join('\n'))
    process.exit(!cmd || cmd === '--help' || cmd === '-h' ? 0 : 1)
  }
}

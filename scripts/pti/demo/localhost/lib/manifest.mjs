// Run manifest read/write. One file per run-id, JSON, redacted.

import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'

const SECRET_KEY_RE = /(secret|password|private[_-]?key|token|seed)/i

export function newRunId(now = new Date()) {
  const yyyy = now.getUTCFullYear()
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(now.getUTCDate()).padStart(2, '0')
  const hh = String(now.getUTCHours()).padStart(2, '0')
  const mi = String(now.getUTCMinutes()).padStart(2, '0')
  const ss = String(now.getUTCSeconds()).padStart(2, '0')
  const rand = Math.random().toString(16).slice(2, 6)
  return `${yyyy}${mm}${dd}-${hh}${mi}${ss}-${rand}`
}

export function runDirFor(repoRoot, runId) {
  return path.join(repoRoot, '.local', 'demo', runId)
}

export function manifestPath(runDir) {
  return path.join(runDir, 'run-manifest.json')
}

function gitCommit(repoRoot) {
  const r = spawnSync('git', ['-C', repoRoot, 'rev-parse', '--short', 'HEAD'], { stdio: 'pipe' })
  if (r.status !== 0) return 'unknown'
  return String(r.stdout).trim()
}

function cliVersion(repoRoot) {
  try {
    const pkg = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8'))
    return pkg.version ?? '0.0.0'
  } catch {
    return '0.0.0'
  }
}

export function initialManifest({ runId, repoRoot, scenario }) {
  return {
    runId,
    cliVersion: cliVersion(repoRoot),
    gitCommit: gitCommit(repoRoot),
    scenario: scenario.name,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    result: 'in-progress',
    networkMode: 'loopback-simulated',
    ipAuthBypassed: false,
    electionIds: {},
    servicePorts: {},
    services: [],
    steps: [],
    artifacts: {},
  }
}

export function redact(obj) {
  if (obj === null || obj === undefined) return obj
  if (Array.isArray(obj)) return obj.map(redact)
  if (typeof obj === 'object') {
    const out = {}
    for (const [k, v] of Object.entries(obj)) {
      out[k] = SECRET_KEY_RE.test(k) ? '[REDACTED]' : redact(v)
    }
    return out
  }
  return obj
}

export function ensureDir(p) {
  mkdirSync(p, { recursive: true })
}

export function openManifest(runDir) {
  const file = manifestPath(runDir)
  if (!existsSync(file)) {
    throw new Error(`manifest not found at ${file}`)
  }
  const handle = {
    path: file,
    read() {
      return JSON.parse(readFileSync(file, 'utf8'))
    },
    record(patch) {
      const current = handle.read()
      const merged = applyPatch(current, patch)
      writeFileSync(file, JSON.stringify(redact(merged), null, 2) + '\n')
      return merged
    },
  }
  return handle
}

export function writeManifest(runDir, manifest) {
  ensureDir(runDir)
  writeFileSync(manifestPath(runDir), JSON.stringify(redact(manifest), null, 2) + '\n')
}

function applyPatch(base, patch) {
  if (typeof patch !== 'object' || patch === null) return patch
  const out = { ...base }
  for (const [k, v] of Object.entries(patch)) {
    if (k === 'steps:append' && Array.isArray(out.steps)) {
      out.steps = [...out.steps, v]
    } else if (v && typeof v === 'object' && !Array.isArray(v) && typeof base[k] === 'object' && base[k] !== null && !Array.isArray(base[k])) {
      out[k] = { ...base[k], ...v }
    } else {
      out[k] = v
    }
  }
  return out
}

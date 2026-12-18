#!/usr/bin/env node
// Idempotent build of crypto-core's WebAssembly artifacts (pkg/node, pkg/web).
//
// Reads the canonical spec from Shared/crypto/build-spec.json, hashes the spec
// together with the Rust sources that affect the protocol, and only re-runs
// wasm-pack when the resulting fingerprint differs from the marker stored
// alongside each pkg/. Force a rebuild with `--force`.

import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url))
const CIRCUIT_DIR = path.resolve(SCRIPT_DIR, '..')
const WORKSPACE_ROOT = path.resolve(CIRCUIT_DIR, '..')
const CRYPTO_CORE_DIR = path.join(CIRCUIT_DIR, 'crypto-core')
const SPEC_PATH = path.join(WORKSPACE_ROOT, 'Shared', 'crypto', 'build-spec.json')

const TARGETS = [
  { wasmPackTarget: 'web', outDir: 'pkg/web' },
  { wasmPackTarget: 'nodejs', outDir: 'pkg/node' },
]

const FINGERPRINT_SOURCES = [
  path.join(CRYPTO_CORE_DIR, 'Cargo.toml'),
  path.join(CIRCUIT_DIR, 'Cargo.lock'),
  ...walkRustSources(path.join(CRYPTO_CORE_DIR, 'src')),
  path.join(CRYPTO_CORE_DIR, 'build.rs'),
]

function walkRustSources(dir) {
  const out = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      out.push(...walkRustSources(full))
    } else if (entry.isFile() && entry.name.endsWith('.rs')) {
      out.push(full)
    }
  }
  return out
}

function loadSpec() {
  const raw = JSON.parse(readFileSync(SPEC_PATH, 'utf8'))
  const candidateCount = requirePositiveInt(raw.candidateCount, 'candidateCount')
  const merkleTreeDepth = requirePositiveInt(raw.merkleTreeDepth, 'merkleTreeDepth')
  const votesPerVoter = requirePositiveInt(raw.votesPerVoter, 'votesPerVoter')
  return { candidateCount, merkleTreeDepth, votesPerVoter }
}

function requirePositiveInt(value, name) {
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`build-spec.json: ${name} must be a positive integer`)
  }
  return value
}

function computeFingerprint(spec) {
  const hash = createHash('sha256')
  hash.update(JSON.stringify(spec))
  for (const filePath of FINGERPRINT_SOURCES) {
    if (!existsSync(filePath)) continue
    hash.update('\n--')
    hash.update(path.relative(WORKSPACE_ROOT, filePath))
    hash.update('--\n')
    hash.update(readFileSync(filePath))
  }
  return hash.digest('hex').slice(0, 32)
}

function readMarker(markerPath) {
  if (!existsSync(markerPath)) return null
  try {
    return JSON.parse(readFileSync(markerPath, 'utf8'))
  } catch {
    return null
  }
}

function isMarkerFresh(marker, spec, fingerprint, outDir) {
  if (!marker) return false
  if (marker.fingerprint !== fingerprint) return false
  if (marker.candidateCount !== spec.candidateCount) return false
  if (marker.merkleTreeDepth !== spec.merkleTreeDepth) return false
  if (marker.votesPerVoter !== spec.votesPerVoter) return false
  const wasmPath = path.join(outDir, 'crypto_core_bg.wasm')
  if (!existsSync(wasmPath)) return false
  return true
}

function runWasmPack(target, outDir, spec) {
  const generatedManifest = path.join(CRYPTO_CORE_DIR, outDir, 'package.json')
  if (existsSync(generatedManifest)) {
    // Older wasm-pack builds can fail when re-reading their own generated
    // manifest because `repository` is emitted as an object instead of a string.
    rmSync(generatedManifest)
  }

  const env = {
    ...process.env,
    NUM_CANDIDATES: String(spec.candidateCount),
    MERKLE_TREE_DEPTH: String(spec.merkleTreeDepth),
    VOTES_PER_VOTER: String(spec.votesPerVoter),
    XDG_CACHE_HOME: process.env.XDG_CACHE_HOME ?? path.join(CIRCUIT_DIR, '.cache'),
  }
  const result = spawnSync(
    'wasm-pack',
    ['build', '--target', target, '--out-dir', outDir, '--no-opt'],
    { cwd: CRYPTO_CORE_DIR, stdio: 'inherit', env },
  )
  if (result.status !== 0) {
    throw new Error(`wasm-pack build --target ${target} failed`)
  }
}

function main() {
  const force = process.argv.includes('--force')
  const spec = loadSpec()
  const fingerprint = computeFingerprint(spec)

  for (const { wasmPackTarget, outDir } of TARGETS) {
    const absoluteOutDir = path.join(CRYPTO_CORE_DIR, outDir)
    const markerPath = path.join(absoluteOutDir, '.build-spec.json')
    const marker = readMarker(markerPath)

    if (!force && isMarkerFresh(marker, spec, fingerprint, absoluteOutDir)) {
      console.log(`[skip] ${outDir} already matches spec ${fingerprint}`)
      continue
    }

    console.log(`[build] wasm-pack --target ${wasmPackTarget} -> ${outDir}`)
    runWasmPack(wasmPackTarget, outDir, spec)

    writeFileSync(
      markerPath,
      `${JSON.stringify({ ...spec, fingerprint }, null, 2)}\n`,
    )
    console.log(`[ok] ${outDir} (spec ${fingerprint})`)
  }
}

try {
  main()
} catch (err) {
  console.error(`[error] ${err.message}`)
  process.exit(1)
}

#!/usr/bin/env node
// Shared Node/npm runtime helpers for setup scripts.

import { existsSync, readFileSync, readdirSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'

export function parseMajor(versionText) {
  const match = String(versionText ?? '').match(/v?(\d+)(?:\.\d+)?(?:\.\d+)?/)
  return match ? Number.parseInt(match[1], 10) : null
}

export function readNodeMajorFromNvmrc(nvmrcPath, fallbackMajor = 22) {
  if (!existsSync(nvmrcPath)) return fallbackMajor
  const major = Number.parseInt(readFileSync(nvmrcPath, 'utf8').trim(), 10)
  return Number.isFinite(major) ? major : fallbackMajor
}

export function findBundledNpmCli(nodeBinary = process.execPath) {
  return path.resolve(path.dirname(nodeBinary), '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js')
}

function findInstalledNodeBinary(allowedMajors) {
  const majorPreference = [...new Set(allowedMajors)].filter(Number.isInteger)
  if (majorPreference.length === 0) return null

  const versionsDir = path.join(process.env.NVM_DIR ?? path.join(os.homedir(), '.nvm'), 'versions', 'node')
  if (!existsSync(versionsDir)) return null

  const parseVersion = (dirname) => {
    const match = dirname.match(/^v(\d+)\.(\d+)\.(\d+)$/)
    return match ? { dirname, major: +match[1], minor: +match[2], patch: +match[3] } : null
  }

  const compareDesc = (a, b) => {
    if (a.major !== b.major) return b.major - a.major
    if (a.minor !== b.minor) return b.minor - a.minor
    return b.patch - a.patch
  }

  const versions = readdirSync(versionsDir).map(parseVersion).filter(Boolean)
    .filter((version) => majorPreference.includes(version.major))
    .sort((a, b) => {
      const ai = majorPreference.indexOf(a.major)
      const bi = majorPreference.indexOf(b.major)
      return ai !== bi ? ai - bi : compareDesc(a, b)
    })

  for (const version of versions) {
    const binary = path.join(versionsDir, version.dirname, 'bin', process.platform === 'win32' ? 'node.exe' : 'node')
    if (existsSync(binary)) return binary
  }
  return null
}

export function maybeReexecWithCompatibleNode({ allowedMajors, contextLabel, guardEnvVar = 'PTI_NODE_REEXEC' }) {
  if (!Array.isArray(allowedMajors) || allowedMajors.length === 0) return
  if (allowedMajors.includes(parseMajor(process.versions.node))) return
  if (process.env[guardEnvVar] === '1') return

  const target = findInstalledNodeBinary(allowedMajors)
  if (!target || target === process.execPath) return

  process.stdout.write(`[INFO] ${contextLabel}: re-executing with ${target}\n`)
  const result = spawnSync(target, [process.argv[1], ...process.argv.slice(2)], {
    stdio: 'inherit',
    env: {
      ...process.env,
      PATH: [path.dirname(target), process.env.PATH].filter(Boolean).join(path.delimiter),
      [guardEnvVar]: '1',
    },
  })

  if (result.error) {
    throw new Error(`failed to re-execute ${contextLabel} with ${target}: ${result.error.message}`)
  }
  process.exit(result.status ?? 1)
}

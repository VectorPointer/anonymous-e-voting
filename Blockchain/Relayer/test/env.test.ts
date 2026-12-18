import assert from 'node:assert/strict'
import { mkdtemp, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { reloadEnvFile } from '../src/config/env.js'

const HOT_RELOAD_KEYS = [
  'DOTENV_CONFIG_PATH',
  'RELAYER_REGISTRY_PATH',
  'LOCALHOST_RELAYER_PRIVATE_KEY',
] as const

test('reloadEnvFile mirrors hot-reloadable keys exactly', async () => {
  const snapshot = Object.fromEntries(
    HOT_RELOAD_KEYS.map((key) => [key, process.env[key]]),
  ) as Record<(typeof HOT_RELOAD_KEYS)[number], string | undefined>
  const rootDir = await mkdtemp(path.join(os.tmpdir(), 'relayer-env-'))
  const envPath = path.join(rootDir, '.env')

  try {
    process.env.DOTENV_CONFIG_PATH = envPath
    process.env.RELAYER_REGISTRY_PATH = '/tmp/old-registry.json'

    await writeFile(envPath, 'RELAYER_REGISTRY_PATH=/tmp/new-registry.json\n', 'utf8')
    reloadEnvFile()

    assert.equal(process.env.RELAYER_REGISTRY_PATH, '/tmp/new-registry.json')
  } finally {
    for (const key of HOT_RELOAD_KEYS) {
      const value = snapshot[key]
      if (value === undefined) {
        delete process.env[key]
      } else {
        process.env[key] = value
      }
    }
  }
})

test('reloadEnvFile removes keys not present in the new env file', async () => {
  const snapshot = Object.fromEntries(
    HOT_RELOAD_KEYS.map((key) => [key, process.env[key]]),
  ) as Record<(typeof HOT_RELOAD_KEYS)[number], string | undefined>
  const rootDir = await mkdtemp(path.join(os.tmpdir(), 'relayer-env-'))
  const envPath = path.join(rootDir, '.env')

  try {
    process.env.DOTENV_CONFIG_PATH = envPath
    process.env.RELAYER_REGISTRY_PATH = '/tmp/old-registry.json'

    // .env file is empty — no RELAYER_REGISTRY_PATH key
    await writeFile(envPath, '', 'utf8')
    reloadEnvFile()

    assert.equal(process.env.RELAYER_REGISTRY_PATH, undefined)
  } finally {
    for (const key of HOT_RELOAD_KEYS) {
      const value = snapshot[key]
      if (value === undefined) {
        delete process.env[key]
      } else {
        process.env[key] = value
      }
    }
  }
})

test('reloadEnvFile refreshes registry-owned env secrets when present', async () => {
  const snapshot = Object.fromEntries(
    HOT_RELOAD_KEYS.map((key) => [key, process.env[key]]),
  ) as Record<(typeof HOT_RELOAD_KEYS)[number], string | undefined>
  const rootDir = await mkdtemp(path.join(os.tmpdir(), 'relayer-env-'))
  const envPath = path.join(rootDir, '.env')

  try {
    process.env.DOTENV_CONFIG_PATH = envPath
    process.env.RELAYER_REGISTRY_PATH = '/tmp/registry.json'
    process.env.LOCALHOST_RELAYER_PRIVATE_KEY = 'old-key'

    await writeFile(
      envPath,
      'RELAYER_REGISTRY_PATH=/tmp/registry.json\nLOCALHOST_RELAYER_PRIVATE_KEY=new-key\n',
      'utf8',
    )
    reloadEnvFile(['LOCALHOST_RELAYER_PRIVATE_KEY'])

    assert.equal(process.env.LOCALHOST_RELAYER_PRIVATE_KEY, 'new-key')
  } finally {
    for (const key of HOT_RELOAD_KEYS) {
      const value = snapshot[key]
      if (value === undefined) {
        delete process.env[key]
      } else {
        process.env[key] = value
      }
    }
  }
})

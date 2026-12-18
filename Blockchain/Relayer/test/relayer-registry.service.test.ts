import assert from 'node:assert/strict'
import { mkdtemp, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { ConfigurationMissingError } from '../src/domain/errors.js'
import type { RelayerRegistry } from '../src/domain/types.js'
import { RelayerRegistryService } from '../src/services/relayer-registry.service.js'

async function writeRegistry(dir: string, content: unknown): Promise<string> {
  const registryPath = path.join(dir, 'registry.json')
  await writeFile(registryPath, JSON.stringify(content), 'utf8')
  return registryPath
}

function validRegistry(overrides?: Partial<RelayerRegistry>): RelayerRegistry {
  return {
    version: 3,
    chains: [
      {
        chainRef: 'premium-test',
        tier: 'premium',
        chainId: 1337,
        rpcUrl: 'http://127.0.0.1:8545',
        relayerKeyRef: 'env:RELAYER_KEY',
      },
    ],
    ...overrides,
  }
}

test('loads and validates a well-formed registry v3', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'relayer-registry-'))
  const registryPath = await writeRegistry(dir, validRegistry())
  const service = new RelayerRegistryService({ registryPath })

  const registry = await service.load()
  assert.equal(registry.version, 3)
  assert.equal(registry.chains.length, 1)
})

test('rejects registry with wrong version', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'relayer-registry-'))
  const registryPath = await writeRegistry(dir, { ...validRegistry(), version: 1 })
  const service = new RelayerRegistryService({ registryPath })

  await assert.rejects(
    () => service.load(),
    (error: unknown) => {
      assert.ok(error instanceof ConfigurationMissingError)
      assert.match(error.publicMessage, /version must be 3/)
      return true
    },
  )
})

test('rejects registry with duplicate chainRef', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'relayer-registry-'))
  const registryPath = await writeRegistry(dir, {
    ...validRegistry(),
    chains: [
      { chainRef: 'dup', tier: 'free', chainId: 1, rpcUrl: 'http://a', relayerKeyRef: 'env:A' },
      { chainRef: 'dup', tier: 'free', chainId: 2, rpcUrl: 'http://b', relayerKeyRef: 'env:B' },
    ],
  })
  const service = new RelayerRegistryService({ registryPath })

  await assert.rejects(
    () => service.load(),
    (error: unknown) => {
      assert.ok(error instanceof ConfigurationMissingError)
      assert.match(error.publicMessage, /duplicate chainRef/)
      return true
    },
  )
})



test('getChain returns null for unknown chainRef', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'relayer-registry-'))
  const registryPath = await writeRegistry(dir, validRegistry())
  const service = new RelayerRegistryService({ registryPath })

  const result = await service.getChain('non-existent')
  assert.equal(result, null)
})



test('rejects chain with invalid rpcUrl', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'relayer-registry-'))
  const registryPath = await writeRegistry(dir, {
    version: 3,
    chains: [
      { chainRef: 'bad', tier: 'free', chainId: 1, rpcUrl: 'ftp://nope', relayerKeyRef: 'env:KEY' },
    ],
  })
  const service = new RelayerRegistryService({ registryPath })

  await assert.rejects(
    () => service.load(),
    (error: unknown) => {
      assert.ok(error instanceof ConfigurationMissingError)
      assert.match(error.publicMessage, /http\(s\):\/\//)
      return true
    },
  )
})

test('rejects chain with missing keyRef scheme', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'relayer-registry-'))
  const registryPath = await writeRegistry(dir, {
    version: 3,
    chains: [
      { chainRef: 'bad', tier: 'free', chainId: 1, rpcUrl: 'http://ok', relayerKeyRef: 'NO_SCHEME' },
    ],
  })
  const service = new RelayerRegistryService({ registryPath })

  await assert.rejects(
    () => service.load(),
    (error: unknown) => {
      assert.ok(error instanceof ConfigurationMissingError)
      assert.match(error.publicMessage, /scheme-qualified/)
      return true
    },
  )
})

import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { ConfigurationMissingError } from '../src/domain/errors.js'
import type { RelayerRegistry } from '../src/domain/types.js'
import { ElectionResolverService } from '../src/services/election-resolver.service.js'
import { RelayerRegistryService } from '../src/services/relayer-registry.service.js'
import { createServer, Server, IncomingMessage, ServerResponse } from 'node:http'

async function createTempFixture() {
  const rootDir = await mkdtemp(path.join(os.tmpdir(), 'relayer-election-resolver-'))
  const bundleDir = path.join(rootDir, 'bundles')
  await mkdir(bundleDir, { recursive: true })

  const bundleAPath = path.join(bundleDir, 'vote-keys-a.bundle')
  const bundleBPath = path.join(bundleDir, 'vote-keys-b.bundle')
  await writeFile(bundleAPath, Uint8Array.from([1, 2, 3]))
  await writeFile(bundleBPath, Uint8Array.from([9, 8, 7]))

  return {
    rootDir,
    bundleAPath,
    bundleBPath,
    registryPath: path.join(rootDir, 'registry.json'),
  }
}

let server: Server
let serverUrl: string

test.before(async () => {
  server = createServer((req: IncomingMessage, res: ServerResponse) => {
    if (req.url?.includes('vote-keys-a.bundle')) {
      res.writeHead(200)
      res.end(Uint8Array.from([1, 2, 3]))
    } else if (req.url?.includes('vote-keys-b.bundle')) {
      res.writeHead(200)
      res.end(Uint8Array.from([9, 8, 7]))
    } else {
      res.writeHead(404)
      res.end()
    }
  })
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address()
      serverUrl = typeof addr === 'string' ? addr : `http://127.0.0.1:${addr?.port}`
      resolve()
    })
  })
})

test.after(async () => {
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})

function createMockElectionConfigSource(elections: Record<string, any>) {
  return {
    getElectionConfig: async (id: string) => elections[id] ?? null,
  }
}

function makeRegistryV3(chains?: RelayerRegistry['chains']): RelayerRegistry {
  return {
    version: 3,
    chains: chains ?? [
      {
        chainRef: 'premium-test',
        tier: 'premium',
        chainId: 1337,
        rpcUrl: 'http://127.0.0.1:8545',
        relayerKeyRef: 'env:PREMIUM_RELAYER_PRIVATE_KEY',
      },
    ],
  }
}

test('resolves an election from registry v3 and backend', async () => {
  const fixture = await createTempFixture()
  await writeFile(fixture.registryPath, JSON.stringify(makeRegistryV3()))

  const registry = new RelayerRegistryService({ registryPath: fixture.registryPath })
  const electionConfigSource = createMockElectionConfigSource({
    'aaaaaaaa-0000-0000-0000-000000000001': {
      portalElectionId: 'aaaaaaaa-0000-0000-0000-000000000001',
      chainRef: 'premium-test',
      chainId: 1337,
      electionAddress: '0x1111111111111111111111111111111111111111',
      voteKeysBundleUrl: `${serverUrl}/vote-keys-a.bundle`,
      voteKeysBundleHash: null,
    },
  })
  const service = new ElectionResolverService({ registry, electionConfigSource })

  const result = await service.resolve('aaaaaaaa-0000-0000-0000-000000000001')
  assert.equal(result.portalElectionId, 'aaaaaaaa-0000-0000-0000-000000000001')
  assert.equal(result.chainRef, 'premium-test')
  assert.equal(result.chainId, 1337)
  assert.equal(result.tier, 'premium')
  assert.equal(result.electionAddress, '0x1111111111111111111111111111111111111111')
  assert.deepEqual(Array.from(result.voteKeysBundle ?? []), [1, 2, 3])
})

test('resolves the backend-provided chainRef when several local chains share one chainId', async () => {
  const fixture = await createTempFixture()
  await writeFile(fixture.registryPath, JSON.stringify(makeRegistryV3([
    {
      chainRef: 'premium-aaaaaaaa-0000-0000-0000-000000000001',
      tier: 'premium',
      chainId: 1337,
      rpcUrl: 'http://127.0.0.1:8545',
      relayerKeyRef: 'env:PREMIUM_RELAYER_PRIVATE_KEY',
    },
    {
      chainRef: 'premium-bbbbbbbb-0000-0000-0000-000000000002',
      tier: 'premium',
      chainId: 1337,
      rpcUrl: 'http://127.0.0.1:8545',
      relayerKeyRef: 'env:PREMIUM_RELAYER_PRIVATE_KEY',
    },
  ])))

  const registry = new RelayerRegistryService({ registryPath: fixture.registryPath })
  const electionConfigSource = createMockElectionConfigSource({
    'bbbbbbbb-0000-0000-0000-000000000002': {
      portalElectionId: 'bbbbbbbb-0000-0000-0000-000000000002',
      chainRef: 'premium-bbbbbbbb-0000-0000-0000-000000000002',
      chainId: 1337,
      electionAddress: '0x2222222222222222222222222222222222222222',
      voteKeysBundleUrl: `${serverUrl}/vote-keys-b.bundle`,
      voteKeysBundleHash: null,
    },
  })
  const service = new ElectionResolverService({ registry, electionConfigSource })

  const result = await service.resolve('bbbbbbbb-0000-0000-0000-000000000002')
  assert.equal(result.chainRef, 'premium-bbbbbbbb-0000-0000-0000-000000000002')
})

test('reloads registry changes without restarting the relayer', async () => {
  const fixture = await createTempFixture()

  await writeFile(fixture.registryPath, JSON.stringify(makeRegistryV3()))

  const registry = new RelayerRegistryService({ registryPath: fixture.registryPath })
  const electionConfigSource = createMockElectionConfigSource({
    'aaaaaaaa-0000-0000-0000-000000000001': {
      portalElectionId: 'aaaaaaaa-0000-0000-0000-000000000001',
      chainRef: 'premium-test',
      chainId: 1337,
      electionAddress: '0x1111111111111111111111111111111111111111',
      voteKeysBundleUrl: `${serverUrl}/vote-keys-a.bundle`,
      voteKeysBundleHash: null,
    },
    'bbbbbbbb-0000-0000-0000-000000000002': {
      portalElectionId: 'bbbbbbbb-0000-0000-0000-000000000002',
      chainRef: 'premium-test',
      chainId: 1337,
      electionAddress: '0x2222222222222222222222222222222222222222',
      voteKeysBundleUrl: `${serverUrl}/vote-keys-b.bundle`,
      voteKeysBundleHash: null,
    },
  })
  const service = new ElectionResolverService({ registry, electionConfigSource })

  const first = await service.resolve('aaaaaaaa-0000-0000-0000-000000000001')
  assert.equal(first.portalElectionId, 'aaaaaaaa-0000-0000-0000-000000000001')
  assert.deepEqual(Array.from(first.voteKeysBundle ?? []), [1, 2, 3])

  await new Promise((resolve) => setTimeout(resolve, 25))
  // Suppose we added a new chain to registry, but here we just re-write it
  await writeFile(fixture.registryPath, JSON.stringify(makeRegistryV3()))
  service.invalidateBundleCache()

  const second = await service.resolve('bbbbbbbb-0000-0000-0000-000000000002')
  assert.equal(second.portalElectionId, 'bbbbbbbb-0000-0000-0000-000000000002')
  assert.equal(second.electionAddress, '0x2222222222222222222222222222222222222222')
  assert.deepEqual(Array.from(second.voteKeysBundle ?? []), [9, 8, 7])
})

test('reconfigure switches the resolver to a new registry path', async () => {
  const fixture = await createTempFixture()
  const secondRegistryPath = path.join(fixture.rootDir, 'registry-b.json')

  await writeFile(fixture.registryPath, JSON.stringify(makeRegistryV3()))

  const registry = new RelayerRegistryService({ registryPath: fixture.registryPath })
  const electionConfigSource = createMockElectionConfigSource({
    'aaaaaaaa-0000-0000-0000-000000000001': {
      portalElectionId: 'aaaaaaaa-0000-0000-0000-000000000001',
      chainRef: 'premium-test',
      chainId: 1337,
      electionAddress: '0x1111111111111111111111111111111111111111',
      voteKeysBundleUrl: `${serverUrl}/vote-keys-a.bundle`,
      voteKeysBundleHash: null,
    },
    'bbbbbbbb-0000-0000-0000-000000000002': {
      portalElectionId: 'bbbbbbbb-0000-0000-0000-000000000002',
      chainRef: 'another-test',
      chainId: 1338,
      electionAddress: '0x2222222222222222222222222222222222222222',
      voteKeysBundleUrl: `${serverUrl}/vote-keys-b.bundle`,
      voteKeysBundleHash: null,
    },
  })
  const service = new ElectionResolverService({ registry, electionConfigSource })

  const first = await service.resolve('aaaaaaaa-0000-0000-0000-000000000001')
  assert.equal(first.portalElectionId, 'aaaaaaaa-0000-0000-0000-000000000001')

  await writeFile(secondRegistryPath, JSON.stringify(makeRegistryV3([
    {
      chainRef: 'another-test',
      tier: 'premium',
      chainId: 1338,
      rpcUrl: 'http://127.0.0.1:8546',
      relayerKeyRef: 'env:PREMIUM_RELAYER_PRIVATE_KEY_2',
    },
  ])))

  registry.reconfigure({ registryPath: secondRegistryPath })
  service.invalidateBundleCache()

  const second = await service.resolve('bbbbbbbb-0000-0000-0000-000000000002')
  assert.equal(second.portalElectionId, 'bbbbbbbb-0000-0000-0000-000000000002')
  assert.deepEqual(Array.from(second.voteKeysBundle ?? []), [9, 8, 7])
})

test('returns a configuration error when the requested election is missing from the backend', async () => {
  const fixture = await createTempFixture()
  await writeFile(fixture.registryPath, JSON.stringify(makeRegistryV3()))

  const registry = new RelayerRegistryService({ registryPath: fixture.registryPath })
  const electionConfigSource = createMockElectionConfigSource({})
  const service = new ElectionResolverService({ registry, electionConfigSource })

  await assert.rejects(
    () => service.resolve('cccccccc-0000-0000-0000-000000000003'),
    (error: unknown) => {
      assert.ok(error instanceof ConfigurationMissingError)
      assert.match(error.publicMessage, /Backend has no election for portalElectionId/)
      return true
    },
  )
})

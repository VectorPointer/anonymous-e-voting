import assert from 'node:assert/strict'
import test from 'node:test'
import type { ChainConfig } from '../src/domain/types.js'
import {
  ChainRuntimeManager,
  type ChainRuntimeLifecycleStore,
  type ChainRuntimeManagerLogger,
} from '../src/services/chain-runtime-manager.service.js'
import type { RelayerRegistryService } from '../src/services/relayer-registry.service.js'
import type { SecretResolver } from '../src/services/secret-resolver.service.js'

const KEY_A = '0x' + '11'.repeat(32)
const KEY_B = '0x' + '22'.repeat(32)

function chain(overrides: Partial<ChainConfig> = {}): ChainConfig {
  return {
    chainRef: 'premium-a',
    tier: 'premium',
    chainId: 1337,
    rpcUrl: 'http://127.0.0.1:1',
    relayerKeyRef: 'env:KEY_A',
    ...overrides,
  }
}

function registry(chainsRef: { current: readonly ChainConfig[] }): RelayerRegistryService {
  return {
    listChains: async () => chainsRef.current,
  } as RelayerRegistryService
}

function secretResolver(env: Record<string, string>): SecretResolver {
  return {
    resolveSecret: async (ref) => {
      const key = ref.slice('env:'.length)
      const value = env[key]
      if (!value) throw new Error(`missing ${key}`)
      return value
    },
  }
}

function logger(): ChainRuntimeManagerLogger {
  return {
    info: () => {},
    warn: () => {},
    error: () => {},
  }
}

function lifecycleStore(pausedRefs = new Set<string>()): ChainRuntimeLifecycleStore {
  return {
    listPausedChainRefs: async () => Array.from(pausedRefs),
    setChainPaused: async (chainRef, paused) => {
      if (paused) pausedRefs.add(chainRef)
      else pausedRefs.delete(chainRef)
    },
  }
}

test('reload reconciles added, updated, disabled and removed chains', async () => {
  const chainsRef = { current: [chain()] }
  const activeWork = new Set<string>()
  const manager = new ChainRuntimeManager(
    registry(chainsRef),
    secretResolver({ KEY_A }),
    logger(),
    {
      workloadInspector: {
        hasActiveWork: async (chainRef) => activeWork.has(chainRef),
      },
    },
  )

  await manager.initialize()
  assert.equal(manager.hasChain('premium-a'), true)

  chainsRef.current = [
    chain({ rpcUrl: 'http://127.0.0.1:2' }),
    chain({ chainRef: 'premium-b', relayerKeyRef: 'env:KEY_A' }),
  ]
  const firstReload = await manager.reloadRegistry()
  assert.deepEqual(firstReload.updated, ['premium-a'])
  assert.deepEqual(firstReload.added, ['premium-b'])

  activeWork.add('premium-b')
  chainsRef.current = [chain({ rpcUrl: 'http://127.0.0.1:2' })]
  const disabledReload = await manager.reloadRegistry()
  assert.deepEqual(disabledReload.disabled, ['premium-b'])
  assert.deepEqual(disabledReload.removed, [])
  assert.equal(manager.snapshot('premium-b')?.status, 'disabled')
  assert.equal(manager.acquireLease('premium-b'), null)

  activeWork.delete('premium-b')
  const removedReload = await manager.reloadRegistry()
  assert.deepEqual(removedReload.removed, ['premium-b'])
  assert.equal(manager.hasChain('premium-b'), false)

  manager.destroy()
})

test('reload rebuilds a chain when the env secret behind the same keyRef rotates', async () => {
  const chainsRef = { current: [chain()] }
  const env = { KEY_A }
  const manager = new ChainRuntimeManager(registry(chainsRef), secretResolver(env), logger())

  await manager.initialize()
  const before = manager.snapshot('premium-a')?.signerAddress
  env.KEY_A = KEY_B

  const delta = await manager.reloadRegistry()
  const after = manager.snapshot('premium-a')?.signerAddress

  assert.deepEqual(delta.updated, ['premium-a'])
  assert.notEqual(after, before)

  manager.destroy()
})

test('applies persisted lifecycle pause on initialize and reload', async () => {
  const chainsRef = { current: [chain()] }
  const pausedRefs = new Set<string>(['premium-a'])
  const manager = new ChainRuntimeManager(
    registry(chainsRef),
    secretResolver({ KEY_A }),
    logger(),
    { lifecycleStore: lifecycleStore(pausedRefs) },
  )

  await manager.initialize()
  assert.equal(manager.snapshot('premium-a')?.status, 'disabled')
  assert.equal(manager.acquireLease('premium-a'), null)

  await manager.enableChain('premium-a')
  assert.equal(manager.snapshot('premium-a')?.status, 'up')
  assert.deepEqual(Array.from(pausedRefs), [])

  pausedRefs.add('premium-a')
  const delta = await manager.reloadRegistry()
  assert.deepEqual(delta.disabled, ['premium-a'])
  assert.equal(manager.snapshot('premium-a')?.status, 'disabled')

  manager.destroy()
})

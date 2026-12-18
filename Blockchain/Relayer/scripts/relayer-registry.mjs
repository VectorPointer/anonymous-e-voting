#!/usr/bin/env node
import fs from 'node:fs/promises'
import path from 'node:path'
import { CHAIN_TIERS } from '../../../Shared/crypto/contracts.js'

const SUPPORTED_TIERS = new Set(CHAIN_TIERS)

const ENV_FALLBACKS = {
  registryPath: 'RELAYER_REGISTRY_PATH',
  chainRef: 'REGISTRY_CHAIN_REF',
  tier: 'REGISTRY_CHAIN_TIER',
  chainId: 'REGISTRY_CHAIN_ID',
  rpcUrl: 'REGISTRY_RPC_URL',
  relayerKeyRef: 'REGISTRY_RELAYER_KEY_REF',
  electionId: 'REGISTRY_ELECTION_ID',
  electionAddress: 'REGISTRY_ELECTION_ADDRESS',
  voteKeysBundlePath: 'REGISTRY_VOTE_KEYS_BUNDLE_PATH',
  portalElectionId: 'REGISTRY_PORTAL_ELECTION_ID',
}

function usage(exitCode = 0) {
  const stream = exitCode === 0 ? process.stdout : process.stderr
  stream.write(`Usage:
  node Relayer/scripts/relayer-registry.mjs init --registry-path <path>
  node Relayer/scripts/relayer-registry.mjs upsert-chain \\
    --registry-path <path> \\
    --chain-ref <ref> --tier <free|premium> --chain-id <n> \\
    --rpc-url <url> --relayer-key-ref <scheme:value>

All flags also accept env fallbacks using RELAYER_REGISTRY_PATH and REGISTRY_*.
`)
  process.exit(exitCode)
}

function toCamelCase(flagName) {
  return flagName.replace(/-([a-z])/g, (_, char) => char.toUpperCase())
}

function parseArgs(argv) {
  const command = argv[0]
  if (!command || command === '--help' || command === '-h') usage(0)
  if (!['init', 'upsert-chain'].includes(command)) {
    throw new Error(`Unknown command: ${command}`)
  }

  const options = {}
  for (let index = 1; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--help' || arg === '-h') usage(0)
    if (!arg.startsWith('--')) throw new Error(`Unexpected positional argument: ${arg}`)

    const key = toCamelCase(arg.slice(2))
    const value = argv[index + 1]
    if (value === undefined || value.startsWith('--')) {
      throw new Error(`Missing value for ${arg}`)
    }
    options[key] = value
    index += 1
  }

  for (const [key, envName] of Object.entries(ENV_FALLBACKS)) {
    if ((options[key] === undefined || options[key] === '') && process.env[envName]) {
      options[key] = process.env[envName]
    }
  }

  return { command, options }
}

function requireString(value, label) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`${label} is required`)
  }
  return value.trim()
}

function requireObject(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label} must be an object`)
  }
  return value
}

function optionalString(value) {
  if (value === undefined || value === null || value === '') return null
  return requireString(value, 'optional string')
}

function requireTier(value) {
  const tier = requireString(value, 'tier').toLowerCase()
  if (!SUPPORTED_TIERS.has(tier)) {
    throw new Error(`tier must be one of ${Array.from(SUPPORTED_TIERS).join(', ')}`)
  }
  return tier
}

function requirePositiveInteger(value, label) {
  const parsed = typeof value === 'number' ? value : Number(requireString(value, label))
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new Error(`${label} must be a positive integer`)
  }
  return parsed
}

function requireRpcUrl(value) {
  const raw = requireString(value, 'rpc url')
  if (!/^https?:\/\//i.test(raw) && !/^wss?:\/\//i.test(raw)) {
    throw new Error('rpc url must be a http(s):// or ws(s):// URL')
  }
  return raw
}

function requireSecretRef(value) {
  const raw = requireString(value, 'relayer key ref')
  if (!raw.includes(':')) {
    throw new Error("relayer key ref must be scheme-qualified, for example 'env:RELAYER_KEY'")
  }
  return raw
}

function requireAddress(value) {
  const raw = requireString(value, 'election address')
  if (!/^0x[0-9a-fA-F]{40}$/.test(raw)) {
    throw new Error('election address must be a 0x-prefixed 20-byte address')
  }
  return raw
}

function requireRegistryShape(parsed) {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('registry must be a JSON object')
  }
  if (parsed.version !== 3) {
    throw new Error(`registry version must be 3 (got: ${String(parsed.version)})`)
  }
  if (!Array.isArray(parsed.chains)) throw new Error('registry.chains must be an array')
  return parsed
}

async function readRegistry(registryPath) {
  try {
    const raw = await fs.readFile(registryPath, 'utf8')
    return requireRegistryShape(JSON.parse(raw))
  } catch (error) {
    if (error?.code === 'ENOENT') {
      return { version: 3, chains: [] }
    }

    // In development mode: wipe completely if anything is wrong (version mismatch, syntax error, etc.)
    console.warn(`[WARN] Invalid registry format detected, wiping clean: ${error.message}`)
    return { version: 3, chains: [] }
  }
}

function assertNoDuplicateChains(chains) {
  const seen = new Set()
  for (const [index, raw] of chains.entries()) {
    const chain = requireObject(raw, `registry.chains[${index}]`)
    const chainRef = requireString(chain.chainRef, `registry.chains[${index}].chainRef`)
    requireTier(chain.tier)
    requirePositiveInteger(chain.chainId, `registry.chains[${index}].chainId`)
    requireRpcUrl(chain.rpcUrl)
    requireSecretRef(chain.relayerKeyRef)
    if (seen.has(chainRef)) throw new Error(`registry contains duplicate chainRef '${chainRef}'`)
    seen.add(chainRef)
  }
}

function validateRegistryConsistency(registry) {
  assertNoDuplicateChains(registry.chains)
}

async function writeRegistryAtomic(registryPath, registry) {
  const resolved = path.resolve(registryPath)
  await fs.mkdir(path.dirname(resolved), { recursive: true })
  const temporaryPath = `${resolved}.${process.pid}.${Date.now()}.tmp`
  try {
    await fs.writeFile(temporaryPath, `${JSON.stringify(registry, null, 2)}\n`, 'utf8')
    await fs.rename(temporaryPath, resolved)
  } catch (error) {
    await fs.rm(temporaryPath, { force: true }).catch(() => { })
    throw error
  }
  return resolved
}

function upsertBy(array, predicate, build) {
  const index = array.findIndex(predicate)
  if (index === -1) {
    return [...array, build(null)]
  }

  const next = array.slice()
  next[index] = build(array[index])
  return next
}

async function initRegistry(options) {
  const registryPath = requireString(options.registryPath, 'registry path')
  const registry = await readRegistry(registryPath)
  validateRegistryConsistency(registry)
  const resolved = await writeRegistryAtomic(registryPath, registry)
  return { command: 'init', registryPath: resolved, chains: registry.chains.length }
}

async function upsertChain(options) {
  const registryPath = requireString(options.registryPath, 'registry path')
  const chainRef = requireString(options.chainRef, 'chain ref')
  const tier = requireTier(options.tier)
  const chainId = requirePositiveInteger(options.chainId, 'chain id')
  const rpcUrl = requireRpcUrl(options.rpcUrl)
  const relayerKeyRef = requireSecretRef(options.relayerKeyRef)

  const registry = await readRegistry(registryPath)
  validateRegistryConsistency(registry)

  const chains = upsertBy(
    registry.chains,
    (chain) => chain.chainRef === chainRef,
    (existing) => ({
      ...(existing ?? {}),
      chainRef,
      tier,
      chainId,
      rpcUrl,
      relayerKeyRef,
    }),
  )

  const updated = {
    ...registry,
    version: 3,
    updatedAt: new Date().toISOString(),
    chains,
  }
  validateRegistryConsistency(updated)
  const resolved = await writeRegistryAtomic(registryPath, updated)

  return {
    command: 'upsert-chain',
    registryPath: resolved,
    chainRef,
    chains: updated.chains.length,
  }
}

async function main() {
  const { command, options } = parseArgs(process.argv.slice(2))
  const result = command === 'init'
    ? await initRegistry(options)
    : await upsertChain(options)
  process.stdout.write(`${JSON.stringify(result)}\n`)
}

main().catch((error) => {
  process.stderr.write(`[relayer-registry] ${error instanceof Error ? error.message : String(error)}\n`)
  process.exit(1)
})

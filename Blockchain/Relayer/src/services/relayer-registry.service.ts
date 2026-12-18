import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { CHAIN_TIERS } from '../../../../Shared/crypto/contracts.js'
import { ConfigurationMissingError } from '../domain/errors.js'
import type {
  ChainConfig,
  ChainRef,
  ChainTier,
  RelayerRegistry,
} from '../domain/types.js'

const SUPPORTED_TIERS: ReadonlySet<ChainTier> = new Set(CHAIN_TIERS)

interface CachedRegistry {
  readonly registryPath: string
  readonly mtimeMs: number
  readonly registry: RelayerRegistry
  readonly chainsByRef: ReadonlyMap<ChainRef, ChainConfig>
  readonly chainsByChainId: ReadonlyMap<number, ChainConfig>
}

export interface RelayerRegistryConfig {
  registryPath: string
}

function requireObject(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ConfigurationMissingError(`${label} must be an object`)
  }
  return value as Record<string, unknown>
}

function requireString(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new ConfigurationMissingError(`${label} must be a non-empty string`)
  }
  return value.trim()
}

function requireTier(value: unknown, label: string): ChainTier {
  const raw = requireString(value, label).toLowerCase()
  if (!SUPPORTED_TIERS.has(raw as ChainTier)) {
    throw new ConfigurationMissingError(
      `${label} must be one of ${Array.from(SUPPORTED_TIERS).join(', ')} (got: ${raw})`,
    )
  }
  return raw as ChainTier
}

function requirePositiveInteger(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
    throw new ConfigurationMissingError(`${label} must be a positive integer (got: ${String(value)})`)
  }
  return value
}

function requireSecretRef(value: unknown, label: string): string {
  const raw = requireString(value, label)
  if (!raw.includes(':')) {
    throw new ConfigurationMissingError(
      `${label} must be a scheme-qualified reference (e.g. 'env:VAR_NAME')`,
    )
  }
  return raw
}

function requireRpcUrl(value: unknown, label: string): string {
  const raw = requireString(value, label)
  if (!/^https?:\/\//i.test(raw) && !/^wss?:\/\//i.test(raw)) {
    throw new ConfigurationMissingError(`${label} must be a http(s):// or ws(s):// URL`)
  }
  return raw
}

function parseChain(raw: unknown, index: number): ChainConfig {
  const record = requireObject(raw, `registry.chains[${index}]`)
  return {
    chainRef: requireString(record.chainRef, `registry.chains[${index}].chainRef`),
    tier: requireTier(record.tier, `registry.chains[${index}].tier`),
    chainId: requirePositiveInteger(record.chainId, `registry.chains[${index}].chainId`),
    rpcUrl: requireRpcUrl(record.rpcUrl, `registry.chains[${index}].rpcUrl`),
    relayerKeyRef: requireSecretRef(record.relayerKeyRef, `registry.chains[${index}].relayerKeyRef`),
  }
}

/**
 * RelayerRegistryService is the single source of truth for *configured*
 * chains. Election metadata is no longer stored here — Backend is the
 * authoritative source for election configuration (see BackendElectionClient).
 *
 * Keeping this layer chain-only makes validation testable and hot reload
 * a structural diff over plain chain data.
 */
export class RelayerRegistryService {
  private cache: CachedRegistry | null = null

  constructor(private config: RelayerRegistryConfig) {}

  reconfigure(config: RelayerRegistryConfig): void {
    if (config.registryPath === this.config.registryPath) {
      return
    }
    this.config = { ...config }
    this.cache = null
  }

  getRegistryPath(): string {
    return this.config.registryPath
  }

  async load(): Promise<RelayerRegistry> {
    const cached = await this.loadCached()
    return cached.registry
  }

  async getChain(chainRef: ChainRef): Promise<ChainConfig | null> {
    const cached = await this.loadCached()
    return cached.chainsByRef.get(chainRef) ?? null
  }

  async getChainByChainId(chainId: number): Promise<ChainConfig | null> {
    const cached = await this.loadCached()
    return cached.chainsByChainId.get(chainId) ?? null
  }

  async listChains(): Promise<readonly ChainConfig[]> {
    const cached = await this.loadCached()
    return cached.registry.chains
  }

  private async loadCached(): Promise<CachedRegistry> {
    const resolved = path.resolve(this.config.registryPath)
    let metadata
    try {
      metadata = await stat(resolved)
    } catch (error) {
      throw new ConfigurationMissingError(
        `Relayer registry does not exist or is not readable: ${resolved} (${error instanceof Error ? error.message : String(error)})`,
      )
    }

    if (this.cache && this.cache.registryPath === resolved && this.cache.mtimeMs === metadata.mtimeMs) {
      return this.cache
    }

    let raw: string
    try {
      raw = await readFile(resolved, 'utf8')
    } catch (error) {
      throw new ConfigurationMissingError(
        `Failed to read relayer registry at ${resolved}: ${error instanceof Error ? error.message : String(error)}`,
      )
    }

    let parsed: unknown
    try {
      parsed = JSON.parse(raw) as unknown
    } catch (error) {
      throw new ConfigurationMissingError(
        `Relayer registry contains malformed JSON: ${error instanceof Error ? error.message : String(error)}`,
      )
    }

    const registry = this.validate(parsed)
    const chainsByRef = new Map<ChainRef, ChainConfig>()
    const chainsByChainId = new Map<number, ChainConfig>()

    for (const chain of registry.chains) {
      if (chainsByRef.has(chain.chainRef)) {
        throw new ConfigurationMissingError(`Relayer registry contains duplicate chainRef '${chain.chainRef}'`)
      }
      chainsByRef.set(chain.chainRef, chain)
      if (!chainsByChainId.has(chain.chainId)) {
        chainsByChainId.set(chain.chainId, chain)
      }
    }

    const premiumChainCount = new Map<ChainRef, number>()
    for (const chain of registry.chains) {
      if (chain.tier === 'premium') {
        premiumChainCount.set(chain.chainRef, (premiumChainCount.get(chain.chainRef) ?? 0) + 1)
      }
    }

    this.cache = { registryPath: resolved, mtimeMs: metadata.mtimeMs, registry, chainsByRef, chainsByChainId }
    return this.cache
  }

  private validate(parsed: unknown): RelayerRegistry {
    const record = requireObject(parsed, 'registry')
    if (record.version !== 3) {
      throw new ConfigurationMissingError(
        `Relayer registry version must be 3 (got: ${String(record.version)}). `
        + 'Remove the "elections" array and set "version": 3 — election config is now sourced from Backend.',
      )
    }
    if (!Array.isArray(record.chains)) {
      throw new ConfigurationMissingError('registry.chains must be an array')
    }

    const chains = record.chains.map((entry, index) => parseChain(entry, index))
    return { version: 3, chains }
  }
}

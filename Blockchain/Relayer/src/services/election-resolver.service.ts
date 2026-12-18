import { ConfigurationMissingError } from '../domain/errors.js'
import type { ElectionConfigSource, ResolvedElectionConfig } from '../domain/types.js'
import type { RelayerRegistryService } from './relayer-registry.service.js'
import { fetchVoteKeysBundleFromUrl } from './vote-keys.service.js'

export interface ElectionResolverDependencies {
  readonly electionConfigSource: ElectionConfigSource
  readonly registry: RelayerRegistryService
}

/**
 * Resolves a portalElectionId (UUID) into everything a use-case needs to
 * enqueue a vote intent.
 *
 * Election metadata (chainRef, address, chainId, bundle URL) comes from
 * BackendElectionClient. Chain runtime config comes from the local registry,
 * keyed by the backend-provided chainRef and validated against chainId.
 *
 * The vote-keys bundle is fetched once per election from the URL
 * provided by Backend and held in memory for the process lifetime.
 * invalidateBundleCache() is called by the hot-reload path when the
 * registry changes, forcing a re-fetch on the next vote.
 */
export class ElectionResolverService {
  private readonly bundleCache = new Map<string, Promise<Uint8Array | null>>()

  constructor(private readonly deps: ElectionResolverDependencies) {}

  invalidateBundleCache(): void {
    this.bundleCache.clear()
  }

  async resolve(portalElectionId: string): Promise<ResolvedElectionConfig> {
    const electionConfig = await this.deps.electionConfigSource.getElectionConfig(portalElectionId)
    if (!electionConfig) {
      throw new ConfigurationMissingError(
        `Backend has no election for portalElectionId ${portalElectionId}. `
        + 'Verify the election exists and its crypto artifacts are ready.',
      )
    }

    const chain = await this.deps.registry.getChain(electionConfig.chainRef)
    if (!chain) {
      throw new ConfigurationMissingError(
        `No chain runtime configured for chainRef ${electionConfig.chainRef} `
        + `(portalElectionId: ${portalElectionId}). Add it to the relayer registry.`,
      )
    }
    if (chain.chainId !== electionConfig.chainId) {
      throw new ConfigurationMissingError(
        `Configured chainRef ${electionConfig.chainRef} has chainId ${chain.chainId}, `
        + `but Backend returned chainId ${electionConfig.chainId} for portalElectionId ${portalElectionId}.`,
      )
    }

    return {
      portalElectionId: electionConfig.portalElectionId,
      state: electionConfig.state,
      chainRef: chain.chainRef,
      chainId: chain.chainId,
      tier: chain.tier,
      electionAddress: electionConfig.electionAddress,
      voteKeysBundle: await this.loadBundleCached(
        electionConfig.voteKeysBundleUrl,
        portalElectionId,
      ),
    }
  }

  private async loadBundleCached(
    bundleUrl: string | null,
    cacheKey: string,
  ): Promise<Uint8Array | null> {
    if (!bundleUrl) return null

    const cached = this.bundleCache.get(cacheKey)
    if (cached) return cached

    const pending = fetchVoteKeysBundleFromUrl(bundleUrl)
    this.bundleCache.set(cacheKey, pending)
    try {
      return await pending
    } catch (error) {
      this.bundleCache.delete(cacheKey)
      throw error
    }
  }

}

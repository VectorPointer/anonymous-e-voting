import { ethers } from 'ethers'
import { AbstractInternalClient } from '../../../../Shared/internal-api/client.js'
import { InternalErrorCode } from '../../../../Shared/internal-api/errors.js'
import { internalRoutes } from '../../../../Shared/internal-api/routes.js'
import type { InternalElectionConfig } from '../../../../Shared/internal-api/contracts.js'
import type { InternalClientConfig } from '../../../../Shared/internal-api/client.js'
import { ConfigurationMissingError } from '../domain/errors.js'
import type { ElectionConfig, ElectionConfigSource } from '../domain/types.js'

export type BackendElectionClientConfig = InternalClientConfig

/**
 * Fetches election configuration from Backend's internal API.
 * Implements ElectionConfigSource so ElectionResolverService is decoupled
 * from the transport layer.
 *
 * Uses HTTP ETags for caching: a 304 response means the data is unchanged
 * and the last known config is returned from the in-memory cache. The cache
 * updates atomically on every 200 response, so state changes are reflected
 * on the next poll without any fixed TTL.
 *
 * invalidateCache() flushes all cached entries — called by the hot-reload
 * path when the relayer registry changes.
 */
export class BackendElectionClient extends AbstractInternalClient implements ElectionConfigSource {
  private readonly configCache = new Map<string, ElectionConfig>()

  constructor(config: BackendElectionClientConfig) {
    super(config)
  }

  async getElectionConfig(portalElectionId: string): Promise<ElectionConfig | null> {
    const path = internalRoutes.v1.electionConfig(portalElectionId)

    let raw: InternalElectionConfig | null
    try {
      raw = await this.get<InternalElectionConfig>(path)
    } catch (err: unknown) {
      if (
        typeof err === 'object' && err !== null
        && 'code' in err
        && (err as { code: string }).code === InternalErrorCode.ELECTION_NOT_READY
      ) {
        throw new ConfigurationMissingError(
          `Election ${portalElectionId} is not deployed on-chain yet. `
          + 'Deploy and import the voting contracts before accepting votes.',
        )
      }
      if (
        typeof err === 'object' && err !== null
        && 'code' in err
        && (err as { code: string }).code === InternalErrorCode.ELECTION_NOT_FOUND
      ) {
        return null
      }
      if (
        typeof err === 'object' && err !== null
        && 'statusCode' in err
        && (err as { statusCode: number }).statusCode === 404
      ) {
        return null
      }
      const cause = err instanceof Error && err.cause instanceof Error ? ` (cause: ${err.cause.message})` : ''
      throw new ConfigurationMissingError(
        `Backend internal API error for portalElectionId ${portalElectionId}: `
        + (err instanceof Error ? err.message : String(err))
        + cause,
      )
    }

    if (raw === null) {
      // 304 Not Modified — return cached value
      const cached = this.configCache.get(portalElectionId)
      if (cached) {
        return cached
      }
      // Cache miss despite 304 — this should not happen in practice,
      // but handle it gracefully by treating it as not found.
      return null
    }

    const config = parseElectionConfig(raw, portalElectionId)
    this.configCache.set(portalElectionId, config)
    return config
  }

  invalidateCache(): void {
    this.configCache.clear()
    this.clearEtagCache()
  }
}

function parseElectionConfig(raw: InternalElectionConfig, requestedId: string): ElectionConfig {
  if (raw.electionAddress === 'unconfigured') {
    throw new ConfigurationMissingError(
      `Election ${requestedId} is not deployed on-chain yet. `
      + 'Deploy and import the voting contracts before accepting votes.',
    )
  }

  let electionAddress: string
  try {
    electionAddress = ethers.getAddress(raw.electionAddress)
  } catch {
    throw new ConfigurationMissingError(
      `Backend returned invalid electionAddress for portalElectionId ${requestedId}: ${raw.electionAddress}`,
    )
  }

  const chainId = raw.chainId
  if (!Number.isInteger(chainId) || chainId < 1) {
    throw new ConfigurationMissingError(
      `Backend returned invalid chainId for portalElectionId ${requestedId}: ${chainId}`,
    )
  }

  return {
    portalElectionId:   raw.portalElectionId,
    state:              raw.state,
    chainRef:           raw.chainRef,
    electionAddress,
    chainId,
    voteKeysBundleUrl:  raw.voteKeysBundleUrl,
    voteKeysBundleHash: raw.voteKeysBundleHash,
  }
}

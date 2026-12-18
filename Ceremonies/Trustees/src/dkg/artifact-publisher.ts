import { setTimeout as delay } from 'node:timers/promises'
import type { TrusteePublicArtifact } from '../../../../Shared/crypto/dkg-contracts.js'
import { AbstractInternalClient } from '../../../../Shared/internal-api/client.js'
import type { InternalClientConfig } from '../../../../Shared/internal-api/client.js'
import { internalRoutes } from '../../../../Shared/internal-api/routes.js'
import { InternalApiError } from '../../../../Shared/internal-api/errors.js'

const DEFAULT_TIMEOUT_MS = 10_000
const DEFAULT_RETRY_COUNT = 5
const DEFAULT_RETRY_DELAY_MS = 2_000

export interface BackendArtifactPublisherConfig extends InternalClientConfig {
  portalElectionId: string
  publisherTrusteeId?: string | null
  retryCount?: number
  retryDelayMs?: number
}

export interface BackendArtifactImportResult {
  status: 'imported' | 'skipped'
  attempted: boolean
  targetPath: string | null
  statusCode: number | null
  skippedReason: string | null
}

function normalizePositiveInteger(value: number | undefined, fallback: number): number {
  return Number.isInteger(value) && Number(value) > 0 ? Number(value) : fallback
}

function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 425 || status === 429 || status === 500 || status === 502 || status === 503 || status === 504
}

export class BackendArtifactPublisher extends AbstractInternalClient {
  private readonly portalElectionId: string
  private readonly publisherTrusteeId: string | null
  private readonly retryCount: number
  private readonly retryDelayMs: number

  constructor(config: BackendArtifactPublisherConfig) {
    super(config)
    this.portalElectionId = config.portalElectionId.trim()
    this.publisherTrusteeId = config.publisherTrusteeId?.trim() || null
    this.retryCount = normalizePositiveInteger(config.retryCount, DEFAULT_RETRY_COUNT)
    this.retryDelayMs = normalizePositiveInteger(config.retryDelayMs, DEFAULT_RETRY_DELAY_MS)

    if (this.portalElectionId.length === 0) {
      throw new Error('Backend artifact publisher requires PORTAL_ELECTION_ID')
    }
  }

  async publish(
    trusteeId: string,
    artifact: TrusteePublicArtifact,
  ): Promise<BackendArtifactImportResult> {
    if (this.publisherTrusteeId && trusteeId !== this.publisherTrusteeId) {
      return {
        status: 'skipped',
        attempted: false,
        targetPath: null,
        statusCode: null,
        skippedReason: `artifact publication is assigned to trustee ${this.publisherTrusteeId}`,
      }
    }

    const path = internalRoutes.v1.importDkgArtifact(this.portalElectionId)
    let lastError: Error | null = null

    for (let attempt = 1; attempt <= this.retryCount; attempt += 1) {
      try {
        await this.post(path, artifact)
        return {
          status: 'imported',
          attempted: true,
          targetPath: path,
          statusCode: 200,
          skippedReason: null,
        }
      } catch (error) {
        const normalizedError = error instanceof Error ? error : new Error(String(error))
        const statusCode = error instanceof InternalApiError ? error.statusCode : null

        if (
          attempt === this.retryCount
          || (statusCode !== null && !isRetryableStatus(statusCode))
        ) {
          throw normalizedError
        }

        lastError = normalizedError
      }

      await delay(this.retryDelayMs)
    }

    throw lastError ?? new Error('backend artifact import failed without a concrete error')
  }
}

import type { Logger } from '../domain/logger.js'
import type { TallyResult } from '../../../../Shared/crypto/tally-contracts.js'
import { AbstractInternalClient } from '../../../../Shared/internal-api/client.js'
import type { InternalClientConfig } from '../../../../Shared/internal-api/client.js'
import { internalRoutes } from '../../../../Shared/internal-api/routes.js'
import { InternalApiError } from '../../../../Shared/internal-api/errors.js'
import { UpstreamUnavailableError } from '../domain/errors.js'

export interface BackendPublisherConfig extends InternalClientConfig {
  readonly retryCount?: number
  readonly retryDelayMs?: number
}

export interface BackendImportOutcome {
  readonly status: 'imported' | 'skipped' | 'failed'
  readonly reason?: string
}

/**
 * Single-purpose HTTP client: pushes the final tally result into the
 * Backend's internal import endpoint. Kept separate from Besu I/O
 * because the two upstreams fail independently and carry different
 * retry semantics.
 */
export class BackendPublisher extends AbstractInternalClient {
  private readonly retryCount: number
  private readonly retryDelayMs: number

  constructor(
    config: BackendPublisherConfig,
    private readonly logger: Logger,
  ) {
    super(config)
    this.retryCount = config.retryCount ?? 3
    this.retryDelayMs = config.retryDelayMs ?? 1_500
  }

  async publishTallyResult(
    portalElectionId: string,
    result: TallyResult,
  ): Promise<BackendImportOutcome> {
    const path = internalRoutes.v1.importTallyResult(portalElectionId)

    const body = {
      specVersion: '1' as const,
      protocolElectionId: result.protocolElectionId,
      tallyId: result.tallyId,
      candidateCount: result.candidateCount,
      votes: result.votes.map((value) => value.toString()),
      threshold: result.threshold,
      requiredTrustees: result.requiredTrustees,
      participatingTrustees: result.participatingTrustees,
      completedAt: result.completedAt,
      resultHash: result.resultHash,
    }

    let lastError: string | null = null
    for (let attempt = 1; attempt <= this.retryCount; attempt += 1) {
      try {
        await this.post(path, body, { idempotencyKey: result.tallyId })
        this.logger.info('tally result imported', { portalElectionId, attempt })
        return { status: 'imported' }
      } catch (error) {
        if (error instanceof InternalApiError) {
          lastError = `HTTP ${error.statusCode}: ${error.message}`
          this.logger.warn('backend import non-2xx', {
            attempt,
            status: error.statusCode,
            code: error.code,
            message: error.message,
          })
          // 4xx: no point retrying
          if (error.statusCode >= 400 && error.statusCode < 500) {
            return { status: 'failed', reason: lastError }
          }
        } else {
          lastError = error instanceof Error ? error.message : String(error)
          this.logger.warn('backend import attempt failed', { attempt, error: lastError })
        }
      }

      if (attempt < this.retryCount) {
        await delay(this.retryDelayMs * attempt)
      }
    }

    throw new UpstreamUnavailableError(
      `backend import failed after ${this.retryCount} attempts: ${lastError}`,
    )
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

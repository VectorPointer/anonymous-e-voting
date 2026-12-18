import { AppError } from '../../lib/errors.js'
import { logger } from '../../lib/logger.js'
import { getJobHandler } from './handlers/index.js'
import { jobRepository, type PublicJob } from './job-repository.js'
import { DbLogSink } from './log-sink.js'
import type { JobRunner } from './types.js'

export interface JobOrchestratorOptions {
  /** Polling interval when the queue is empty. */
  idleDelayMs?: number
  /** Delay after an error inside the dispatch loop. */
  errorDelayMs?: number
}

/**
 * Long-running background worker. In local-dev it runs inside the Backend
 * process; in production it is a separate Deployment with replicas=1 held
 * by a Lease (see Phase 3 manifests).
 *
 * The orchestrator does not execute jobs itself — it delegates to a
 * JobRunner (LocalProcessRunner or K8sJobRunner). That keeps job logic
 * identical between environments and honours DIP.
 */
export class JobOrchestrator {
  private running = false
  private stopRequested = false
  private currentLoop: Promise<void> | null = null
  private readonly idleDelayMs: number
  private readonly errorDelayMs: number

  constructor(private readonly runner: JobRunner, opts: JobOrchestratorOptions = {}) {
    this.idleDelayMs = opts.idleDelayMs ?? 2_000
    this.errorDelayMs = opts.errorDelayMs ?? 5_000
  }

  start(): void {
    if (this.running) return
    this.running = true
    this.stopRequested = false
    logger.info('JobOrchestrator started')
    this.currentLoop = this.loop().catch((err) => {
      logger.error('JobOrchestrator loop crashed', { error: (err as Error).message })
    })
  }

  async stop(): Promise<void> {
    this.stopRequested = true
    if (this.currentLoop) await this.currentLoop
    this.running = false
    logger.info('JobOrchestrator stopped')
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const t = setTimeout(resolve, ms)
      t.unref?.()
    })
  }

  private async loop(): Promise<void> {
    while (!this.stopRequested) {
      try {
        const job = await jobRepository.claimNext()
        if (!job) {
          await this.sleep(this.idleDelayMs)
          continue
        }
        await this.dispatch(job)
      } catch (err) {
        logger.error('JobOrchestrator dispatch error', { error: (err as Error).message })
        await this.sleep(this.errorDelayMs)
      }
    }
  }

  private async dispatch(job: PublicJob): Promise<void> {
    const sink = await DbLogSink.create(job.id)
    await sink.meta(`[orchestrator] claimed job ${job.id} (${job.kind}) attempt=${job.attempt}\n`)

    try {
      const handler = getJobHandler(job.kind)
      await handler.checkPreconditions(job)
      const { result } = await this.runner.run(job, handler, sink)
      await jobRepository.markSucceeded(job.id, result)
      await sink.meta(`[orchestrator] SUCCEEDED\n`)
      logger.info('Job succeeded', { jobId: job.id, kind: job.kind })
    } catch (err) {
      const message = err instanceof AppError ? err.message : (err as Error).message
      const nextStatus = await jobRepository.markFailedOrRetry(job.id, message)
      await sink.meta(`[orchestrator] ${nextStatus} — ${message}\n`)
      logger.warn('Job failed', {
        jobId: job.id,
        kind: job.kind,
        attempt: job.attempt,
        nextStatus,
        error: message,
      })
    }
  }
}

import type { Request, Response } from 'express'
import { BadRequestError, ConflictError, NotFoundError } from '../lib/errors.js'
import type { AuthenticatedRequest } from '../middleware/auth.middleware.js'
import { jobRepository } from '../services/jobs/index.js'
import { getJobHandler } from '../services/jobs/handlers/index.js'
import type { JobKind } from '../db/schema/index.js'

function param(req: Request, name: string): string {
  return req.params[name] as string
}

async function enqueue(
  req: AuthenticatedRequest,
  res: Response,
  kind: JobKind,
  payload: Record<string, unknown> = {},
): Promise<void> {
  const portalElectionId = param(req, 'electionId')

  // Preflight: fail fast with a clear code if preconditions aren't met.
  const pseudoJob = {
    id: 'preflight',
    portalElectionId,
    kind,
    status: 'PENDING' as const,
    createdBy: req.userId,
    payload,
    result: null,
    lastError: null,
    attempt: 0,
    maxAttempts: 3,
    startedAt: null,
    finishedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  }
  await getJobHandler(kind).checkPreconditions(pseudoJob)

  const inflight = await jobRepository.findInflight(portalElectionId, kind)
  if (inflight) throw new ConflictError(`A ${kind} job is already in flight (id=${inflight.id})`)

  const job = await jobRepository.create({
    portalElectionId,
    kind,
    createdBy: req.userId,
    payload,
  })
  res.status(202).json(job)
}

export class AdminJobsController {
  async deployContract(req: Request, res: Response): Promise<void> {
    await enqueue(req as AuthenticatedRequest, res, 'DEPLOY_CONTRACT')
  }

  async publishTally(req: Request, res: Response): Promise<void> {
    await enqueue(req as AuthenticatedRequest, res, 'PUBLISH_TALLY')
  }

  async list(req: Request, res: Response): Promise<void> {
    const jobs = await jobRepository.listByElection(param(req, 'electionId'))
    res.json({ jobs })
  }

  async getById(req: Request, res: Response): Promise<void> {
    const job = await this.resolveJob(req)
    res.json(job)
  }

  async getLogs(req: Request, res: Response): Promise<void> {
    const job = await this.resolveJob(req)
    const cursorRaw = req.query.cursor
    const cursor = cursorRaw ? Number.parseInt(String(cursorRaw), 10) : 0
    if (!Number.isFinite(cursor) || cursor < 0) {
      throw new BadRequestError('cursor must be a non-negative integer')
    }
    const logs = await jobRepository.getLogs(job.id, cursor)
    const nextCursor = logs.length === 0 ? cursor : logs[logs.length - 1].seq
    const terminal = ['SUCCEEDED', 'FAILED', 'CANCELLED'].includes(job.status)
    res.json({
      jobId: job.id,
      status: job.status,
      cursor: nextCursor,
      terminal,
      logs,
    })
  }

  async retry(req: Request, res: Response): Promise<void> {
    const job = await this.resolveJob(req)
    if (job.status !== 'FAILED') {
      throw new ConflictError(`Cannot retry job in status ${job.status}`)
    }
    if (job.attempt >= job.maxAttempts) {
      throw new ConflictError('Job has exhausted retry budget')
    }
    const ok = await jobRepository.requeueFailed(job.id)
    if (!ok) throw new ConflictError('Job is not retriable')
    const updated = await jobRepository.findById(job.id)
    res.status(202).json(updated)
  }

  async cancel(req: Request, res: Response): Promise<void> {
    const job = await this.resolveJob(req)
    if (job.status !== 'PENDING') {
      throw new ConflictError(`Cannot cancel job in status ${job.status} (only PENDING is cancellable)`)
    }
    const ok = await jobRepository.cancelPending(job.id)
    if (!ok) throw new ConflictError('Job could not be cancelled (already picked up)')
    const updated = await jobRepository.findById(job.id)
    res.json(updated)
  }

  private async resolveJob(req: Request) {
    const portalElectionId = param(req, 'electionId')
    const jobId = param(req, 'jobId')
    const job = await jobRepository.findById(jobId)
    if (!job || job.portalElectionId !== portalElectionId) throw new NotFoundError('Job')
    return job
  }
}

export const adminJobsController = new AdminJobsController()

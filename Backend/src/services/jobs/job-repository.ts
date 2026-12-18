import { and, desc, eq, gt, sql } from 'drizzle-orm'
import { db } from '../../db/client.js'
import {
  electionJobs,
  electionJobLogs,
  type ElectionJob,
  type JobKind,
  type JobLogStream,
  type JobStatus,
} from '../../db/schema/index.js'

export interface CreateJobInput {
  portalElectionId: string
  kind: JobKind
  createdBy: string
  payload?: Record<string, unknown>
  maxAttempts?: number
}

export interface PublicJob {
  id: string
  portalElectionId: string
  kind: JobKind
  status: JobStatus
  createdBy: string
  payload: Record<string, unknown> | null
  result: Record<string, unknown> | null
  lastError: string | null
  attempt: number
  maxAttempts: number
  startedAt: Date | null
  finishedAt: Date | null
  createdAt: Date
  updatedAt: Date
}

export interface AppendLogInput {
  jobId: string
  seq: number
  stream: JobLogStream
  chunk: string
}

export interface JobLogEntry {
  id: number
  seq: number
  stream: JobLogStream
  chunk: string
  ts: Date
}

function toPublic(row: ElectionJob): PublicJob {
  return {
    id: row.id,
    portalElectionId: row.portalElectionId,
    kind: row.kind,
    status: row.status,
    createdBy: row.createdBy,
    payload: row.payload ?? null,
    result: row.result ?? null,
    lastError: row.lastError ?? null,
    attempt: row.attempt,
    maxAttempts: row.maxAttempts,
    startedAt: row.startedAt,
    finishedAt: row.finishedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

/**
 * JobRepository: single source of truth for election_jobs and election_job_logs.
 * All state transitions go through this class so that invariants (status
 * machine, attempt counter, log sequence) remain consistent.
 */
export class JobRepository {
  async create(input: CreateJobInput): Promise<PublicJob> {
    const [row] = await db
      .insert(electionJobs)
      .values({
        portalElectionId: input.portalElectionId,
        kind: input.kind,
        createdBy: input.createdBy,
        payload: input.payload ?? null,
        maxAttempts: input.maxAttempts ?? 3,
      })
      .returning()

    return toPublic(row)
  }

  async findById(jobId: string): Promise<PublicJob | null> {
    const [row] = await db
      .select()
      .from(electionJobs)
      .where(eq(electionJobs.id, jobId))
      .limit(1)

    return row ? toPublic(row) : null
  }

  async listByElection(portalElectionId: string, limit = 50): Promise<PublicJob[]> {
    const rows = await db
      .select()
      .from(electionJobs)
      .where(eq(electionJobs.portalElectionId, portalElectionId))
      .orderBy(desc(electionJobs.createdAt))
      .limit(limit)

    return rows.map(toPublic)
  }

  async findInflight(portalElectionId: string, kind: JobKind): Promise<PublicJob | null> {
    const rows = await db
      .select()
      .from(electionJobs)
      .where(and(
        eq(electionJobs.portalElectionId, portalElectionId),
        eq(electionJobs.kind, kind),
      ))
      .orderBy(desc(electionJobs.createdAt))
      .limit(1)

    const row = rows[0]
    if (!row) return null
    if (row.status === 'PENDING' || row.status === 'RUNNING') return toPublic(row)
    return null
  }

  /**
   * Atomically pick the oldest PENDING job using FOR UPDATE SKIP LOCKED
   * and transition it to RUNNING. Returns null if no work is available.
   */
  async claimNext(): Promise<PublicJob | null> {
    const rows = await db.execute<{
      id: string
      portal_election_id: string
      kind: JobKind
      status: JobStatus
      created_by: string
      payload: Record<string, unknown> | null
      result: Record<string, unknown> | null
      last_error: string | null
      attempt: number
      max_attempts: number
      started_at: Date | null
      finished_at: Date | null
      created_at: Date
      updated_at: Date
    }>(sql`
      with picked as (
        select id
        from election_jobs
        where status = 'PENDING'
        order by created_at
        for update skip locked
        limit 1
      )
      update election_jobs j
      set status = 'RUNNING',
          started_at = coalesce(j.started_at, now()),
          attempt = j.attempt + 1,
          updated_at = now()
      from picked
      where j.id = picked.id
      returning j.*
    `)

    const row = (rows as unknown as { rows?: unknown[] }).rows ?? (rows as unknown as unknown[])
    const first = Array.isArray(row) ? row[0] : undefined
    if (!first) return null

    const r = first as Record<string, unknown>
    return toPublic({
      id: r.id as string,
      portalElectionId: r.portal_election_id as string,
      kind: r.kind as JobKind,
      status: r.status as JobStatus,
      createdBy: r.created_by as string,
      payload: (r.payload as Record<string, unknown> | null) ?? null,
      result: (r.result as Record<string, unknown> | null) ?? null,
      lastError: (r.last_error as string | null) ?? null,
      attempt: Number(r.attempt),
      maxAttempts: Number(r.max_attempts),
      startedAt: r.started_at as Date | null,
      finishedAt: r.finished_at as Date | null,
      createdAt: r.created_at as Date,
      updatedAt: r.updated_at as Date,
    })
  }

  async markSucceeded(jobId: string, result: Record<string, unknown>): Promise<void> {
    await db
      .update(electionJobs)
      .set({
        status: 'SUCCEEDED',
        result,
        finishedAt: new Date(),
        lastError: null,
        updatedAt: new Date(),
      })
      .where(eq(electionJobs.id, jobId))
  }

  async markFailedOrRetry(jobId: string, errorMessage: string): Promise<JobStatus> {
    const [row] = await db
      .select({ attempt: electionJobs.attempt, maxAttempts: electionJobs.maxAttempts })
      .from(electionJobs)
      .where(eq(electionJobs.id, jobId))
      .limit(1)

    if (!row) return 'FAILED'

    const terminal = row.attempt >= row.maxAttempts
    const nextStatus: JobStatus = terminal ? 'FAILED' : 'PENDING'

    await db
      .update(electionJobs)
      .set({
        status: nextStatus,
        lastError: errorMessage.slice(0, 8000),
        finishedAt: terminal ? new Date() : null,
        updatedAt: new Date(),
      })
      .where(eq(electionJobs.id, jobId))

    return nextStatus
  }

  async cancelPending(jobId: string): Promise<boolean> {
    const rows = await db
      .update(electionJobs)
      .set({
        status: 'CANCELLED',
        finishedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(and(eq(electionJobs.id, jobId), eq(electionJobs.status, 'PENDING')))
      .returning({ id: electionJobs.id })

    return rows.length > 0
  }

  async requeueFailed(jobId: string): Promise<boolean> {
    const rows = await db
      .update(electionJobs)
      .set({
        status: 'PENDING',
        lastError: null,
        finishedAt: null,
        updatedAt: new Date(),
      })
      .where(and(eq(electionJobs.id, jobId), eq(electionJobs.status, 'FAILED')))
      .returning({ id: electionJobs.id })

    return rows.length > 0
  }

  async appendLog(input: AppendLogInput): Promise<void> {
    await db.insert(electionJobLogs).values({
      jobId: input.jobId,
      seq: input.seq,
      stream: input.stream,
      chunk: input.chunk,
    })
  }

  async getLogs(jobId: string, cursor = 0, limit = 500): Promise<JobLogEntry[]> {
    const rows = await db
      .select({
        id: electionJobLogs.id,
        seq: electionJobLogs.seq,
        stream: electionJobLogs.stream,
        chunk: electionJobLogs.chunk,
        ts: electionJobLogs.ts,
      })
      .from(electionJobLogs)
      .where(and(eq(electionJobLogs.jobId, jobId), gt(electionJobLogs.seq, cursor)))
      .orderBy(electionJobLogs.seq)
      .limit(limit)

    return rows
  }

  async nextLogSeq(jobId: string): Promise<number> {
    const rows = await db.execute<{ max: number | null }>(sql`
      select coalesce(max(seq), 0) as max
      from election_job_logs
      where job_id = ${jobId}
    `)
    const list = (rows as unknown as { rows?: unknown[] }).rows ?? (rows as unknown as unknown[])
    const first = Array.isArray(list) ? (list[0] as { max: number | null } | undefined) : undefined
    return (first?.max ?? 0) + 1
  }
}

export const jobRepository = new JobRepository()

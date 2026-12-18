import { httpRequest } from './httpClient'
import type { Result } from '../lib/result'
import type { ApiError } from './httpClient'

export type JobKind = 'DEPLOY_CONTRACT' | 'PUBLISH_TALLY'
export type JobStatus = 'PENDING' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED'
export type JobLogStream = 'stdout' | 'stderr' | 'meta'

export interface AdminJob {
  id: string
  electionId: string
  kind: JobKind
  status: JobStatus
  createdBy: string
  payload: Record<string, unknown> | null
  result: Record<string, unknown> | null
  lastError: string | null
  attempt: number
  maxAttempts: number
  startedAt: string | null
  finishedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface AdminJobLogEntry {
  id: number
  seq: number
  stream: JobLogStream
  chunk: string
  ts: string
}

export interface AdminJobLogsResponse {
  jobId: string
  status: JobStatus
  cursor: number
  terminal: boolean
  logs: AdminJobLogEntry[]
}

const base = (electionId: string) =>
  `/api/admin/elections/${encodeURIComponent(electionId)}/jobs`

export function enqueueDeploy(electionId: string): Promise<Result<AdminJob, ApiError>> {
  return httpRequest<AdminJob>({ path: `${base(electionId)}/deploy`, method: 'POST' })
}

export function enqueuePublishTally(electionId: string): Promise<Result<AdminJob, ApiError>> {
  return httpRequest<AdminJob>({ path: `${base(electionId)}/publish-tally`, method: 'POST' })
}

export function listJobs(electionId: string): Promise<Result<{ jobs: AdminJob[] }, ApiError>> {
  return httpRequest<{ jobs: AdminJob[] }>({ path: base(electionId) })
}

export function getJob(electionId: string, jobId: string): Promise<Result<AdminJob, ApiError>> {
  return httpRequest<AdminJob>({ path: `${base(electionId)}/${encodeURIComponent(jobId)}` })
}

export function getJobLogs(
  electionId: string,
  jobId: string,
  cursor = 0,
): Promise<Result<AdminJobLogsResponse, ApiError>> {
  return httpRequest<AdminJobLogsResponse>({
    path: `${base(electionId)}/${encodeURIComponent(jobId)}/logs?cursor=${cursor}`,
  })
}

export function retryJob(electionId: string, jobId: string): Promise<Result<AdminJob, ApiError>> {
  return httpRequest<AdminJob>({
    path: `${base(electionId)}/${encodeURIComponent(jobId)}/retry`,
    method: 'POST',
  })
}

export function cancelJob(electionId: string, jobId: string): Promise<Result<AdminJob, ApiError>> {
  return httpRequest<AdminJob>({
    path: `${base(electionId)}/${encodeURIComponent(jobId)}/cancel`,
    method: 'POST',
  })
}

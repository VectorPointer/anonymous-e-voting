import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  cancelJob,
  enqueueDeploy,
  enqueuePublishTally,
  getJob,
  getJobLogs,
  listJobs,
  retryJob,
  type AdminJob,
  type AdminJobLogEntry,
} from '../clients/adminJobsClient'

const JOBS_KEY = (electionId: string) => ['admin-jobs', electionId] as const
const LOGS_POLL_MS = 1500

function unwrap<T>(promise: Promise<{ ok: true, value: T } | { ok: false, error: { message: string } }>): Promise<T> {
  return promise.then((res) => {
    if (!res.ok) throw new Error(res.error.message)
    return res.value
  })
}

export function useElectionJobs(electionId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: electionId ? JOBS_KEY(electionId) : ['admin-jobs', 'nil'],
    enabled: Boolean(electionId) && enabled,
    queryFn: async () => unwrap(listJobs(electionId as string)).then((r) => r.jobs),
    refetchInterval: (q) => {
      const jobs = q.state.data as AdminJob[] | undefined
      const hasActive = jobs?.some((j) => j.status === 'PENDING' || j.status === 'RUNNING')
      return hasActive ? LOGS_POLL_MS : false
    },
  })
}

export function useElectionJobMutations(electionId: string | undefined) {
  const queryClient = useQueryClient()
  const invalidate = () => {
    if (electionId) void queryClient.invalidateQueries({ queryKey: JOBS_KEY(electionId) })
  }

  const deploy = useMutation({
    mutationFn: () => unwrap(enqueueDeploy(electionId as string)),
    onSuccess: invalidate,
  })

  const publishTally = useMutation({
    mutationFn: () => unwrap(enqueuePublishTally(electionId as string)),
    onSuccess: invalidate,
  })

  const retry = useMutation({
    mutationFn: (jobId: string) => unwrap(retryJob(electionId as string, jobId)),
    onSuccess: invalidate,
  })

  const cancel = useMutation({
    mutationFn: (jobId: string) => unwrap(cancelJob(electionId as string, jobId)),
    onSuccess: invalidate,
  })

  return { deploy, publishTally, retry, cancel }
}

export interface UseJobLogsState {
  job: AdminJob | null
  logs: AdminJobLogEntry[]
  isTerminal: boolean
  error: string | null
}

interface JobLogsSnapshot {
  jobId: string | null
  job: AdminJob | null
  logs: AdminJobLogEntry[]
  error: string | null
}

/**
 * Long-polls the job state + new log chunks until the job reaches a
 * terminal state. Logs are accumulated client-side with cursor-based
 * incremental fetching.
 */
export function useJobLogs(electionId: string | undefined, jobId: string | null): UseJobLogsState {
  const [snapshot, setSnapshot] = useState<JobLogsSnapshot>({
    jobId: null,
    job: null,
    logs: [],
    error: null,
  })
  const cursorRef = useRef(0)
  const stoppedRef = useRef(false)

  useEffect(() => {
    cursorRef.current = 0
    stoppedRef.current = false

    if (!electionId || !jobId) return

    let timer: number | null = null

    const tick = async () => {
      if (stoppedRef.current) return
      try {
        const [jobRes, logsRes] = await Promise.all([
          getJob(electionId, jobId),
          getJobLogs(electionId, jobId, cursorRef.current),
        ])
        if (jobRes.ok) {
          setSnapshot((prev) => ({
            jobId,
            job: jobRes.value,
            logs: prev.jobId === jobId ? prev.logs : [],
            error: prev.jobId === jobId ? prev.error : null,
          }))
        }
        if (logsRes.ok) {
          if (logsRes.value.logs.length > 0) {
            setSnapshot((prev) => ({
              jobId,
              job: prev.jobId === jobId ? prev.job : null,
              logs: [...(prev.jobId === jobId ? prev.logs : []), ...logsRes.value.logs],
              error: null,
            }))
            cursorRef.current = logsRes.value.cursor
          }
          if (logsRes.value.terminal) {
            stoppedRef.current = true
            return
          }
        } else {
          setSnapshot((prev) => ({
            jobId,
            job: prev.jobId === jobId ? prev.job : null,
            logs: prev.jobId === jobId ? prev.logs : [],
            error: logsRes.error.message,
          }))
        }
      } catch (err) {
        setSnapshot((prev) => ({
          jobId,
          job: prev.jobId === jobId ? prev.job : null,
          logs: prev.jobId === jobId ? prev.logs : [],
          error: (err as Error).message,
        }))
      }
      if (!stoppedRef.current) {
        timer = window.setTimeout(tick, LOGS_POLL_MS)
      }
    }

    void tick()

    return () => {
      stoppedRef.current = true
      if (timer) window.clearTimeout(timer)
    }
  }, [electionId, jobId])

  const visibleSnapshot = snapshot.jobId === jobId
    ? snapshot
    : { jobId, job: null, logs: [], error: null }

  const isTerminal = useMemo(() => {
    if (!visibleSnapshot.job) return false
    return ['SUCCEEDED', 'FAILED', 'CANCELLED'].includes(visibleSnapshot.job.status)
  }, [visibleSnapshot.job])

  return {
    job: visibleSnapshot.job,
    logs: visibleSnapshot.logs,
    isTerminal,
    error: visibleSnapshot.error,
  }
}

import type { JobKind, JobLogStream } from '../../db/schema/index.js'
import type { PublicJob } from './job-repository.js'

export interface JobLogHandler {
  onLog(stream: JobLogStream, chunk: string): Promise<void>
}

/**
 * Declarative description of how to execute a job. Runners translate this
 * into either a child_process spawn (local) or a Kubernetes Job (k8s).
 *
 * Keeping this a plain data object means JobHandlers do not depend on any
 * runtime — they just describe intent, enabling the same handler to work
 * in both environments (DIP).
 */
export interface ExecutionSpec {
  /** Executable (e.g. 'bash', 'node'). */
  command: string
  args: string[]
  /** Extra environment variables merged over the runner baseline. */
  env: Record<string, string>
  /** Working directory. Defaults to the workspace root. */
  cwd?: string
  /**
   * When set, the child process must write a JSON result to this path.
   * The runner reads and parses it after successful exit.
   */
  resultArtifactPath?: string
  /**
   * Container image to use when running in Kubernetes. Required for
   * K8sJobRunner; ignored by LocalProcessRunner.
   */
  image?: string
  /**
   * Per-spec timeout in milliseconds. Runner enforces it.
   */
  timeoutMs?: number
}

export interface JobHandler<TResult extends Record<string, unknown> = Record<string, unknown>> {
  readonly kind: JobKind
  /**
   * Validate that the election is in a state where this job can run.
   * Throws a BadRequestError / ConflictError with a stable code on failure.
   */
  checkPreconditions(job: PublicJob): Promise<void>
  /**
   * Build the execution spec for this job. Called every attempt — handlers
   * can inspect side-effects already persisted (e.g. contract already
   * deployed) and return a spec that is idempotent (reuse or skip).
   */
  plan(job: PublicJob): Promise<ExecutionSpec | { skip: true, result: TResult }>
  /**
   * Post-process the artifact / stdout and produce the canonical result
   * stored alongside the job. Called after a successful exit.
   */
  finalize(job: PublicJob, artifact: Record<string, unknown> | null): Promise<TResult>
}

export interface JobRunner {
  run(
    job: PublicJob,
    handler: JobHandler,
    sink: JobLogHandler,
  ): Promise<{ result: Record<string, unknown> }>
}

export class JobExecutionError extends Error {
  constructor(message: string, public readonly details?: Record<string, unknown>) {
    super(message)
    this.name = 'JobExecutionError'
  }
}

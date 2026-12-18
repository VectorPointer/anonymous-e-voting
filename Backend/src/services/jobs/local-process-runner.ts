import { spawn } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { JobExecutionError, type ExecutionSpec, type JobHandler, type JobLogHandler, type JobRunner } from './types.js'
import type { PublicJob } from './job-repository.js'
import { logger } from '../../lib/logger.js'

const DEFAULT_TIMEOUT_MS = 15 * 60_000

/**
 * Runs a job by spawning a child process. Line-buffered stdout/stderr are
 * forwarded to the log sink in order; after a zero exit the result
 * artifact is loaded from disk (if the handler asked for one).
 *
 * Suitable for local-dev and CI. Production uses K8sJobRunner.
 */
export class LocalProcessRunner implements JobRunner {
  async run(
    job: PublicJob,
    handler: JobHandler,
    sink: JobLogHandler,
  ): Promise<{ result: Record<string, unknown> }> {
    const plan = await handler.plan(job)

    if ('skip' in plan && plan.skip) {
      await sink.onLog('meta', `[skip] ${job.kind} already satisfied; reusing previous result\n`)
      return { result: plan.result }
    }

    const spec = plan as ExecutionSpec
    await sink.onLog('meta', `[exec] ${spec.command} ${spec.args.join(' ')}\n`)

    await this.execute(spec, sink)

    let artifact: Record<string, unknown> | null = null
    if (spec.resultArtifactPath) {
      try {
        const raw = await readFile(spec.resultArtifactPath, 'utf8')
        artifact = JSON.parse(raw) as Record<string, unknown>
      } catch (err) {
        throw new JobExecutionError(
          `Could not read result artifact at ${spec.resultArtifactPath}: ${(err as Error).message}`,
        )
      }
    }

    const result = await handler.finalize(job, artifact)
    return { result }
  }

  private execute(spec: ExecutionSpec, sink: JobLogHandler): Promise<void> {
    const timeoutMs = spec.timeoutMs ?? DEFAULT_TIMEOUT_MS

    return new Promise<void>((resolve, reject) => {
      const child = spawn(spec.command, spec.args, {
        cwd: spec.cwd,
        env: { ...process.env, ...spec.env },
        stdio: ['ignore', 'pipe', 'pipe'],
      })

      let timedOut = false
      const timer = setTimeout(() => {
        timedOut = true
        child.kill('SIGTERM')
      }, timeoutMs)

      const pipe = (stream: NodeJS.ReadableStream, kind: 'stdout' | 'stderr') => {
        let buffer = ''
        stream.setEncoding?.('utf8')
        stream.on('data', (chunk: string) => {
          buffer += chunk
          const lines = buffer.split(/\r?\n/)
          buffer = lines.pop() ?? ''
          for (const line of lines) {
            void sink.onLog(kind, `${line}\n`).catch((err) => {
              logger.warn('Failed to persist job log chunk', { error: (err as Error).message })
            })
          }
        })
        stream.on('end', () => {
          if (buffer.length > 0) {
            void sink.onLog(kind, buffer).catch(() => undefined)
          }
        })
      }

      if (child.stdout) pipe(child.stdout, 'stdout')
      if (child.stderr) pipe(child.stderr, 'stderr')

      child.on('error', (err) => {
        clearTimeout(timer)
        reject(new JobExecutionError(`Failed to spawn process: ${err.message}`))
      })

      child.on('close', (code, signal) => {
        clearTimeout(timer)
        if (timedOut) {
          reject(new JobExecutionError(`Process timed out after ${timeoutMs}ms`))
          return
        }
        if (code === 0) {
          resolve()
          return
        }
        reject(new JobExecutionError(
          `Process exited with code=${code} signal=${signal ?? 'none'}`,
          { code, signal },
        ))
      })
    })
  }
}

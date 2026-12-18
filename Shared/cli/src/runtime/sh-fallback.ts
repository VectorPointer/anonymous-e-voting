// Bash escape hatch used during the P23 transition. Visibly tagged so demos
// expose every legacy invocation. The presence of this module is itself a
// migration TODO list — when no command imports it, delete it.

import path from 'node:path'
import type { FileSystem } from '../ports/fs.ts'
import type { ProcessRunner } from '../ports/process.ts'
import type { Logger } from '../ports/logger.ts'

export interface ShFallbackOptions {
  readonly repoRoot: string
  readonly script: string                  // path relative to repoRoot
  readonly args?: readonly string[]
  readonly env?: Readonly<Record<string, string>>
  readonly label: string
}

export interface ShFallbackDeps {
  readonly fs: FileSystem
  readonly process: ProcessRunner
  readonly logger: Logger
}

export function shFallback(deps: ShFallbackDeps, opts: ShFallbackOptions): number {
  const file = path.isAbsolute(opts.script) ? opts.script : path.join(opts.repoRoot, opts.script)
  if (!deps.fs.exists(file)) {
    deps.logger.error(`${opts.label}: missing fallback script ${file}`)
    return 5
  }
  deps.logger.info(`[sh-fallback] ${opts.label} → ${path.relative(opts.repoRoot, file)}`)
  const runOpts: { env?: Readonly<Record<string, string>> } = {}
  if (opts.env) runOpts.env = opts.env
  const r = deps.process.run('bash', [file, ...(opts.args ?? [])], runOpts)
  return r.exitCode
}

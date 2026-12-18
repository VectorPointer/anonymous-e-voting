// Generic plan/apply runner for `pti <namespace> <action>` commands.
//
// Single responsibility: orchestrate the lifecycle (parse flags → load config
// → mode gate → confirm gate → emit Plan → audit → apply → audit). The
// Apply step is injected, so the same runner serves typed domain modules
// and the @sh-fallback escape hatch identically.

import path from 'node:path'
import { fileURLToPath } from 'node:url'

import type { FileSystem } from '../ports/fs.ts'
import type { ProcessRunner } from '../ports/process.ts'
import type { Clock } from '../ports/clock.ts'
import type { Logger } from '../ports/logger.ts'
import type { AuditWriter } from '../ports/audit-writer.ts'

import {
  CliError, ApplyError, ValidationError, EXIT,
} from '../core/errors.ts'
import { assertMode, type PtiMode } from '../core/mode.ts'
import { requireConfirms } from '../core/confirm.ts'
import { type Plan, type PlanStep, formatPlan } from '../core/plan.ts'
import type { EnvMap } from '../core/env-file.ts'
import type { AuditEntry, AuditPhase } from '../core/audit.ts'

import { parseFlags, type ParsedFlags } from './parse-flags.ts'
import { loadConfig, type LoadedConfig } from './load-config.ts'

import { nodeFs }            from '../adapters/fs-node.ts'
import { nodeProcess }       from '../adapters/process-node.ts'
import { systemClock }       from '../adapters/clock-system.ts'
import { createStdioLogger } from '../adapters/logger-stdio.ts'
import { createFileAuditWriter } from '../adapters/audit-file.ts'

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export interface ApplyContext {
  readonly command: string
  readonly mode: PtiMode
  readonly config: LoadedConfig
  readonly flags: ParsedFlags
  readonly fs: FileSystem
  readonly process: ProcessRunner
  readonly logger: Logger
  readonly clock: Clock
  readonly repoRoot: string
}

export interface ApplyResult {
  readonly summary?: Readonly<Record<string, unknown>>
}

export type Apply = (ctx: ApplyContext) => Promise<ApplyResult | void>

export interface OpDefinition {
  readonly command: string                       // e.g. "ops blockchain start-election"
  readonly description: string
  readonly allowedModes: readonly PtiMode[]
  readonly requiredConfirms?: readonly string[]
  readonly buildPlan: (ctx: ApplyContext) => Plan
  readonly apply: Apply
  readonly helpExtra?: string
}

export interface RunOpDeps {
  readonly fs?: FileSystem
  readonly process?: ProcessRunner
  readonly clock?: Clock
  readonly auditFile?: string
  readonly repoRoot?: string
  readonly argv?: readonly string[]
}

// ---------------------------------------------------------------------------
// Defaults: derive repoRoot from a known marker, build a Node adapter set.
// ---------------------------------------------------------------------------

function defaultRepoRoot(): string {
  // This file lives at Shared/cli/src/runtime/op-runner.ts → 4 levels up = repo.
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..')
}

// ---------------------------------------------------------------------------
// Help rendering — uniform across every op.
// ---------------------------------------------------------------------------

function renderHelp(def: OpDefinition): string {
  const lines = [
    `Usage: pti ${def.command} --config <file> [--dry-run] [--json] [--confirm-<resource> <token>]`,
    '',
    def.description,
    '',
    `Allowed PTI_MODE: ${def.allowedModes.join(', ')}`,
  ]
  if (def.requiredConfirms?.length) {
    lines.push(`Required confirms in production-isego: ${def.requiredConfirms.map((c) => `--confirm-${c}`).join(', ')}`)
  }
  if (def.helpExtra) lines.push('', def.helpExtra)
  lines.push('')
  return lines.join('\n')
}

// ---------------------------------------------------------------------------
// runOp — the only entry point a leaf command needs.
// ---------------------------------------------------------------------------

export async function runOp(def: OpDefinition, deps: RunOpDeps = {}): Promise<void> {
  const argv = deps.argv ?? process.argv.slice(2)

  if (argv.includes('--help') || argv.includes('-h')) {
    process.stdout.write(renderHelp(def))
    process.exit(EXIT.OK)
  }

  const flags = parseFlags(argv)
  const fs       = deps.fs       ?? nodeFs
  const proc     = deps.process  ?? nodeProcess
  const clock    = deps.clock    ?? systemClock
  const repoRoot = deps.repoRoot ?? defaultRepoRoot()
  const logger   = createStdioLogger({ json: flags.json })
  const writeAudit = (
    audit: AuditWriter,
    phase: AuditPhase,
    config: LoadedConfig,
    mode: PtiMode,
    extra?: AuditEntry['extra'],
    exitCode?: number,
  ): void => {
    const entry: AuditEntry = {
      ts: clock.nowIso(),
      command: def.command,
      mode,
      phase,
      configPath: config.path,
      ...(exitCode !== undefined ? { exitCode } : {}),
      ...(extra ? { extra } : {}),
    }
    audit.append(entry)
  }

  try {
    const config = loadConfig(fs, flags.configFile, repoRoot)
    const mode = assertMode(config.env.PTI_MODE)
    const auditPath = deps.auditFile
      ?? config.env.PTI_AUDIT_LOG
      ?? path.join(repoRoot, '.local', 'audit', 'pti-ops.log')
    const audit: AuditWriter = createFileAuditWriter(fs, auditPath)

    if (!def.allowedModes.includes(mode)) {
      throw new ValidationError(
        `PTI_MODE=${mode} not allowed for "${def.command}" (allowed: ${def.allowedModes.join(', ')})`,
      )
    }
    if (mode === 'production-isego' && def.requiredConfirms?.length) {
      requireConfirms(flags.confirmTokens, def.requiredConfirms, `production-isego ${def.command}`)
    }

    const ctx: ApplyContext = {
      command: def.command,
      mode,
      config,
      flags,
      fs,
      process: proc,
      logger,
      clock,
      repoRoot,
    }

    const plan = def.buildPlan(ctx)
    if (!logger.isJson()) process.stdout.write('\n' + formatPlan(plan) + '\n\n')
    writeAudit(audit, 'plan', config, mode, { steps: plan.steps.map((s: PlanStep) => s.description) })

    if (flags.dryRun) {
      writeAudit(audit, 'dry-run', config, mode)
      if (logger.isJson()) logger.json({ ok: true, dryRun: true, command: def.command, plan })
      else logger.ok('dry-run complete (no side effects)')
      process.exit(EXIT.OK)
    }

    writeAudit(audit, 'apply-start', config, mode)
    const result = await def.apply(ctx)
    writeAudit(audit, 'apply-ok', config, mode, result?.summary, 0)

    if (logger.isJson()) logger.json({ ok: true, command: def.command, ...(result?.summary ?? {}) })
    else logger.ok(`${def.command} complete`)
    process.exit(EXIT.OK)
  } catch (e) {
    if (e instanceof CliError) {
      logger.error(e.message)
      // Best-effort audit on failure.
      try {
        const config = loadConfig(fs, flags.configFile, repoRoot)
        const mode = assertMode(config.env.PTI_MODE)
        const auditPath = deps.auditFile
          ?? config.env.PTI_AUDIT_LOG
          ?? path.join(repoRoot, '.local', 'audit', 'pti-ops.log')
        const audit: AuditWriter = createFileAuditWriter(fs, auditPath)
        writeAudit(
          audit,
          e.exitCode === EXIT.PLAN_REJECTED ? 'rejected' : 'apply-failed',
          config, mode, { error: e.message }, e.exitCode,
        )
      } catch { /* config not loadable, no audit */ }
      process.exit(e.exitCode)
    }
    logger.error(e instanceof Error ? e.message : String(e))
    process.exit(EXIT.APPLY_ERROR)
  }
}

// Helper for the typical "Plan: command + config + mode + flags" shape so
// concrete ops do not duplicate boilerplate.
export function basePlanSteps(ctx: ApplyContext): PlanStep[] {
  const steps: PlanStep[] = [
    { description: `command: pti ${ctx.command}` },
    { description: `config:  ${ctx.config.path}` },
    { description: `mode:    ${ctx.mode}` },
    { description: `dryRun:  ${ctx.flags.dryRun}` },
  ]
  for (const [k, v] of Object.entries(ctx.flags.confirmTokens)) {
    steps.push({ description: `confirm-${k}: ${v}` })
  }
  return steps
}

// Convenience: many ops still delegate to a .sh during P23; this turns the
// shFallback() signature into an Apply.
export function applyShFallback(scriptResolver: (env: EnvMap, flags: ParsedFlags) => string, options: {
  args?: (env: EnvMap, flags: ParsedFlags, ctx: ApplyContext) => readonly string[]
  env?: (env: EnvMap, flags: ParsedFlags, ctx: ApplyContext) => Readonly<Record<string, string>>
} = {}): Apply {
  return async (ctx) => {
    const { shFallback } = await import('./sh-fallback.ts')
    const script = scriptResolver(ctx.config.env, ctx.flags)
    const args = options.args ? options.args(ctx.config.env, ctx.flags, ctx) : []
    const env: Record<string, string> = {
      ...(options.env ? options.env(ctx.config.env, ctx.flags, ctx) : {}),
      PTI_CONFIG: ctx.config.path,
      PTI_MODE:   ctx.mode,
    }
    const code = shFallback(
      { fs: ctx.fs, process: ctx.process, logger: ctx.logger },
      { repoRoot: ctx.repoRoot, script, args, env, label: ctx.command },
    )
    if (code !== 0) throw new ApplyError(`${ctx.command} failed (exit ${code})`)
  }
}

// One-call factory for @sh-fallback wrappers. While a domain is still in
// bash, each leaf command is literally `runOp(shFallbackOp({...}))`. When
// the typed module lands, the wrapper switches to passing a real `apply`
// and `buildPlan`, and this factory call is deleted.
export function shFallbackOp(opts: {
  command: string
  description: string
  allowedModes: readonly PtiMode[]
  requiredConfirms?: readonly string[]
  shScript: string | ((env: EnvMap, flags: ParsedFlags) => string)
  shArgs?:  (env: EnvMap, flags: ParsedFlags) => readonly string[]
  shEnv?:   (env: EnvMap, flags: ParsedFlags) => Readonly<Record<string, string>>
  helpExtra?: string
}): OpDefinition {
  const resolveScript = (env: EnvMap, flags: ParsedFlags): string =>
    typeof opts.shScript === 'function' ? opts.shScript(env, flags) : opts.shScript

  return {
    command: opts.command,
    description: opts.description,
    allowedModes: opts.allowedModes,
    ...(opts.requiredConfirms ? { requiredConfirms: opts.requiredConfirms } : {}),
    ...(opts.helpExtra ? { helpExtra: opts.helpExtra } : {}),
    buildPlan: (ctx) => ({
      title: ctx.command,
      producedAt: ctx.clock.nowIso(),
      steps: [
        ...basePlanSteps(ctx),
        { description: `executor: @sh-fallback ${resolveScript(ctx.config.env, ctx.flags)}` },
      ],
    }),
    apply: async (ctx) => {
      const { shFallback } = await import('./sh-fallback.ts')
      const env: Record<string, string> = {
        ...(opts.shEnv ? opts.shEnv(ctx.config.env, ctx.flags) : {}),
        PTI_CONFIG: ctx.config.path,
        PTI_MODE:   ctx.mode,
      }
      const code = shFallback(
        { fs: ctx.fs, process: ctx.process, logger: ctx.logger },
        {
          repoRoot: ctx.repoRoot,
          script:   resolveScript(ctx.config.env, ctx.flags),
          args:     opts.shArgs ? opts.shArgs(ctx.config.env, ctx.flags) : [],
          env,
          label:    ctx.command,
        },
      )
      if (code !== 0) throw new ApplyError(`${ctx.command} failed (exit ${code})`)
    },
  }
}

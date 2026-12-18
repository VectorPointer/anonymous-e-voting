// Plan describes what an op will do, BEFORE any side effect. Apply consumes
// it. Plans are deterministic given (config, flags, clock).
//
// A Plan is data: it serialises to JSON for k8s Jobs (P18), to a confirm
// prompt for humans, and to audit-log entries. JSON.parse(JSON.stringify(plan))
// must produce an equivalent plan — no functions, no symbols, no undefined.

export interface PlanStep {
  readonly description: string
  readonly metadata?: Readonly<Record<string, string | number | boolean>>
}

// Declarative side-effect descriptor. Drivers use this for dry-run output and
// k8s Job manifests (P18). Keep each entry human-readable.
export type SideEffectKind = 'network' | 'disk' | 'api' | 'process' | 'container'

export interface SideEffect {
  readonly kind: SideEffectKind
  readonly description: string
}

export interface AuditFields {
  readonly actor: string          // PTI_MODE or explicit actor id
  readonly mode: string
  readonly planHash?: string      // sha256 hex of JSON.stringify(inputs)
}

// Plan<T> — T is the typed inputs shape. Use Plan<Record<string, unknown>>
// for legacy/untyped callers; concrete domain ops pass their config type.
export interface Plan<T = Record<string, unknown>> {
  readonly title: string
  readonly steps: readonly PlanStep[]
  readonly producedAt: string     // ISO timestamp
  readonly inputs?: Readonly<T>
  readonly sideEffects?: readonly SideEffect[]
  readonly requiredSecrets?: readonly string[]
  readonly expectedArtifacts?: readonly string[]
  readonly auditFields?: Readonly<AuditFields>
}

export function formatPlan(plan: Plan): string {
  const lines: string[] = []
  lines.push(`=== Plan: ${plan.title} ===`)
  for (const step of plan.steps) {
    lines.push(`  - ${step.description}`)
    if (step.metadata) {
      for (const [k, v] of Object.entries(step.metadata)) {
        lines.push(`      ${k}: ${String(v)}`)
      }
    }
  }
  if (plan.sideEffects?.length) {
    lines.push('  Side effects:')
    for (const se of plan.sideEffects) {
      lines.push(`    [${se.kind}] ${se.description}`)
    }
  }
  if (plan.requiredSecrets?.length) {
    lines.push(`  Required secrets: ${plan.requiredSecrets.join(', ')}`)
  }
  if (plan.expectedArtifacts?.length) {
    lines.push('  Expected artifacts:')
    for (const a of plan.expectedArtifacts) {
      lines.push(`    ${a}`)
    }
  }
  return lines.join('\n')
}

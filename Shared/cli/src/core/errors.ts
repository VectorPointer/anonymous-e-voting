// Single source of truth for exit codes (P02). Errors carry their code so
// the CLI shell can translate them at the boundary without inspecting strings.

export const EXIT = Object.freeze({
  OK:            0,
  USAGE:         2,
  VALIDATION:    3,
  PLAN_REJECTED: 4,
  APPLY_ERROR:   5,
  VERIFY_DRIFT:  6,
})

export type ExitCode = (typeof EXIT)[keyof typeof EXIT]

export class CliError extends Error {
  readonly exitCode: ExitCode
  constructor(message: string, exitCode: ExitCode) {
    super(message)
    this.name = 'CliError'
    this.exitCode = exitCode
  }
}

export class UsageError      extends CliError { constructor(m: string) { super(m, EXIT.USAGE) } }
export class ValidationError extends CliError { constructor(m: string) { super(m, EXIT.VALIDATION) } }
export class PlanRejected    extends CliError { constructor(m: string) { super(m, EXIT.PLAN_REJECTED) } }
export class ApplyError      extends CliError { constructor(m: string) { super(m, EXIT.APPLY_ERROR) } }
export class VerifyDrift     extends CliError { constructor(m: string) { super(m, EXIT.VERIFY_DRIFT) } }

// Audit entry shape. The `AuditWriter` port (see ports/) decides where it
// goes (file, k8s log, syslog). Entries never carry secrets — the caller
// redacts before passing them in.

import type { PtiMode } from './mode.ts'

export type AuditPhase = 'plan' | 'apply-start' | 'apply-ok' | 'apply-failed' | 'rejected' | 'dry-run'

export interface AuditEntry {
  readonly ts: string
  readonly command: string
  readonly mode: PtiMode
  readonly phase: AuditPhase
  readonly configPath: string
  readonly exitCode?: number
  readonly extra?: Readonly<Record<string, unknown>>
}

import type { AuditEntry } from '../core/audit.ts'

export interface AuditWriter {
  append(entry: AuditEntry): void
}

import type { AuditWriter } from '../ports/audit-writer.ts'
import type { AuditEntry } from '../core/audit.ts'
import type { FileSystem } from '../ports/fs.ts'

export function createFileAuditWriter(fs: FileSystem, file: string): AuditWriter {
  fs.ensureDir(file.replace(/\/[^/]+$/, ''))
  return {
    append(entry: AuditEntry) {
      fs.appendText(file, JSON.stringify(entry) + '\n')
    },
  }
}

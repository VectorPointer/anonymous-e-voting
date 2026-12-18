// Pure flag parser. Each command can extend it but the shared shape
// (--config, --dry-run, --json, --confirm-*) is uniform.

import type { ConfirmTokens } from '../core/confirm.ts'

export interface ParsedFlags {
  readonly configFile: string | null
  readonly dryRun: boolean
  readonly json: boolean
  readonly confirmTokens: ConfirmTokens
  readonly rest: readonly string[]
}

export function parseFlags(argv: readonly string[]): ParsedFlags {
  let configFile: string | null = null
  let dryRun = false
  let json = false
  const confirmTokens: Record<string, string> = {}
  const rest: string[] = []
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!
    if (a === '--config')   { configFile = argv[++i] ?? null; continue }
    if (a === '--dry-run')  { dryRun = true; continue }
    if (a === '--json')     { json = true; continue }
    if (a.startsWith('--confirm-')) {
      const key = a.slice('--confirm-'.length)
      confirmTokens[key] = argv[++i] ?? ''
      continue
    }
    rest.push(a)
  }
  return Object.freeze({
    configFile,
    dryRun,
    json,
    confirmTokens: Object.freeze(confirmTokens),
    rest: Object.freeze(rest),
  })
}

export function getRestFlag(rest: readonly string[], name: string): string | undefined {
  const i = rest.indexOf(name)
  return i >= 0 ? rest[i + 1] : undefined
}

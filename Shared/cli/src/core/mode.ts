// Operational modes per P02. The set is closed and used uniformly across
// the CLI: command authorisation, config schema, and audit metadata.

export const MODES = [
  'development-local',
  'ci',
  'staging',
  'production-isego',
  'external-operator',
  'audit',
] as const

export type PtiMode = (typeof MODES)[number]

export function isMode(value: unknown): value is PtiMode {
  return typeof value === 'string' && (MODES as readonly string[]).includes(value)
}

import { ValidationError } from './errors.ts'

export function assertMode(value: unknown): PtiMode {
  if (!isMode(value)) throw new ValidationError(`unknown PTI_MODE: ${String(value)}`)
  return value
}

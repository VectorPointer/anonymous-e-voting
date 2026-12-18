// Typed confirmation tokens. In production-isego, a destructive op refuses
// to apply unless every required token was supplied. The token shape is the
// resource's own identifier (uuid for elections, fqdn for clusters), so a
// fat-fingered command refuses for two independent reasons.

import { PlanRejected } from './errors.ts'

export type ConfirmTokens = Readonly<Record<string, string>>

export function requireConfirms(
  tokens: ConfirmTokens,
  required: readonly string[],
  context: string,
): void {
  const missing = required.filter((k) => !tokens[k])
  if (missing.length === 0) return
  throw new PlanRejected(
    `${context}: refusing to apply without ${missing.map((k) => `--confirm-${k}`).join(', ')}`,
  )
}

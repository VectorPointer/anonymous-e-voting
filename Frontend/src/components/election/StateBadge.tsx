import type { ElectionState } from '../../types'
import { ELECTION_STATE_THEME } from '../../lib/electionStateTheme'

// ──────────────────────────────────────────────────────────
// StateBadge — displays election state with colored badge
// ──────────────────────────────────────────────────────────

interface StateBadgeProps
{
  state: ElectionState
  className?: string
}

export function StateBadge({ state, className = '' }: StateBadgeProps)
{
  const style = ELECTION_STATE_THEME[state] ?? ELECTION_STATE_THEME.SETUP
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium whitespace-nowrap ${style.badgeClassName} ${className}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${style.dotClassName}`} />
      {style.label}
    </span>
  )
}


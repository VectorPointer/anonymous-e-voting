import type { ElectionState } from '../types'

export interface ElectionStateTheme
{
  label: string
  shortDescription: string
  badgeClassName: string
  dotClassName: string
}

export const ELECTION_STATE_THEME: Record<ElectionState, ElectionStateTheme> =
{
  SETUP: {
    label: 'Setup',
    shortDescription: 'Being prepared',
    badgeClassName: 'border-[color:var(--state-setup-border)] bg-[color:var(--state-setup-bg)] text-[color:var(--state-setup-text)]',
    dotClassName: 'bg-[color:var(--state-setup-accent)]',
  },
  REGISTRATION: {
    label: 'Registration',
    shortDescription: 'Accepting voters',
    badgeClassName: 'border-[color:var(--state-registration-border)] bg-[color:var(--state-registration-bg)] text-[color:var(--state-registration-text)]',
    dotClassName: 'bg-[color:var(--state-registration-accent)]',
  },
  VOTING: {
    label: 'Voting open',
    shortDescription: 'Accepting votes',
    badgeClassName: 'border-[color:var(--state-voting-border)] bg-[color:var(--state-voting-bg)] text-[color:var(--state-voting-text)]',
    dotClassName: 'bg-[color:var(--state-voting-accent)]',
  },
  TALLYING: {
    label: 'Tallying',
    shortDescription: 'Counting votes',
    badgeClassName: 'border-[color:var(--state-tallying-border)] bg-[color:var(--state-tallying-bg)] text-[color:var(--state-tallying-text)]',
    dotClassName: 'bg-[color:var(--state-tallying-accent)]',
  },
  CLOSED: {
    label: 'Closed',
    shortDescription: 'Complete',
    badgeClassName: 'border-[color:var(--state-closed-border)] bg-[color:var(--state-closed-bg)] text-[color:var(--state-closed-text)]',
    dotClassName: 'bg-[color:var(--state-closed-accent)]',
  },
}

import { useNavigate } from 'react-router-dom'
import { StateBadge } from './StateBadge'
import type { AdminElectionSummary, AuditorElectionSummary, VoterElectionSummary } from '../../types'
import { formatEuropeanDate } from '../../lib/dates'
import { APP_ROUTES } from '../../lib/routes'

interface BaseCardProps
{
  title: string
  state: AdminElectionSummary['state']
  openTime: string
  closeTime: string
  href: string
  children?: React.ReactNode
}

function BaseElectionCard({ title, state, openTime, closeTime, href, children }: BaseCardProps)
{
  const navigate = useNavigate()

  return (
    <button
      onClick={() => navigate(href)}
      className="group w-full space-y-3 rounded-2xl border border-white/[0.06] bg-[linear-gradient(180deg,rgba(16,16,18,0.98),rgba(8,8,10,0.98))] p-4 text-left transition-all duration-200 hover:border-white/[0.14] hover:shadow-[0_8px_30px_rgba(0,0,0,0.3)] focus:outline-none focus-visible:ring-2 focus-visible:ring-white/30 focus-visible:ring-offset-1 focus-visible:ring-offset-black"
    >
      <div className="flex items-start justify-between gap-3">
        <h3 className="text-white text-sm font-medium line-clamp-2 group-hover:text-zinc-100">{title}</h3>
        <StateBadge state={state} />
      </div>
      <div className="text-xs text-zinc-500 space-y-0.5">
        {children}
        <p>{formatEuropeanDate(openTime)} — {formatEuropeanDate(closeTime)}</p>
      </div>
    </button>
  )
}

interface AdminElectionCardProps
{
  election: AdminElectionSummary
  action?: React.ReactNode
}

export function AdminElectionCard({ election, action }: AdminElectionCardProps)
{
  const navigate = useNavigate()

  return (
    <article className="group rounded-2xl border border-white/[0.06] bg-[linear-gradient(180deg,rgba(16,16,18,0.98),rgba(8,8,10,0.98))] p-4 transition-all duration-200 hover:border-white/[0.14] hover:shadow-[0_8px_30px_rgba(0,0,0,0.3)]">
      <button
        onClick={() => navigate(APP_ROUTES.election(election.portalElectionId))}
        className="w-full space-y-3 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-white/30 focus-visible:ring-offset-1 focus-visible:ring-offset-black"
      >
        <div className="flex items-start justify-between gap-3">
          <h3 className="text-sm font-medium text-white line-clamp-2 group-hover:text-zinc-100">{election.title}</h3>
          <StateBadge state={election.state} />
        </div>
        <div className="space-y-0.5 text-xs text-zinc-500">
          <p>
            <span className="text-zinc-400">{election.rosterCount}</span> roster
            {' \u00B7 '}
            <span className="text-zinc-400">{election.registeredVotersCount}</span> committed
            {' \u00B7 '}
            <span className="text-zinc-400">{election.votesCount}</span> votes
          </p>
          <p>{formatEuropeanDate(election.openTime)} — {formatEuropeanDate(election.closeTime)}</p>
        </div>
      </button>

      {action && (
        <div className="mt-3 flex justify-end border-t border-white/[0.06] pt-3">
          {action}
        </div>
      )}
    </article>
  )
}

export function VoterElectionCard({ election }: { election: VoterElectionSummary })
{
  return (
    <BaseElectionCard
      title={election.title}
      state={election.state}
      openTime={election.openTime}
      closeTime={election.closeTime}
      href={APP_ROUTES.voterElection(election.portalElectionId)}
    >
      <p>{election.hasVoted ? '\u2714 Voted' : 'Not voted yet'}</p>
    </BaseElectionCard>
  )
}

export function AuditorElectionCard({ election }: { election: AuditorElectionSummary })
{
  return (
    <BaseElectionCard
      title={election.title}
      state={election.state}
      openTime={election.openTime}
      closeTime={election.closeTime}
      href={APP_ROUTES.auditorElection(election.portalElectionId)}
    >
      <p><span className="text-zinc-400">{election.votesCount}</span> votes</p>
    </BaseElectionCard>
  )
}

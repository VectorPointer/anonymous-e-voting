import { Alert, Button, PageLayout, Spinner } from '@isego/ui'
import type { AuditableElection } from '../lib/auditApi'
import { AuditNavbar } from '../components/layout/AuditNavbar'
import { formatDateTime } from '../lib/auditFormat'

interface Props {
  sessionEmail: string
  elections: AuditableElection[]
  hiddenCount: number
  isLoading: boolean
  error: string | null
  onSelect: (election: AuditableElection) => void
  onSignOut: () => void
  onRetry: () => void
}

export function ElectionSelectorPage({
  sessionEmail,
  elections,
  hiddenCount,
  isLoading,
  error,
  onSelect,
  onSignOut,
  onRetry,
}: Props) {
  if (isLoading && elections.length === 0) {
    return <Spinner text="Loading your live auditor elections..." />
  }

  return (
    <PageLayout navbar={<AuditNavbar email={sessionEmail} onSignOut={onSignOut} />} maxWidth="5xl" className="space-y-8 pb-12">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div className="space-y-3">
        <p className="text-[11px] font-semibold uppercase tracking-[0.34em] text-zinc-500">Audit workspace</p>
        <h1 className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">Blockchain audit dashboard</h1>
        <p className="max-w-3xl text-sm leading-6 text-zinc-400">
          Open any election where you are assigned as auditor. Each card links to a focused audit workspace with
          persistent contract activity, relevant blocks, nullifiers and tally changes.
        </p>
        </div>
        <Button variant="secondary" size="sm" onClick={onRetry} isLoading={isLoading} loadingText="Refreshing...">
          Refresh
        </Button>
      </div>

      {error ? (
        <Alert variant="error">
          {error}
          <div className="mt-3">
            <Button variant="secondary" size="sm" onClick={onRetry}>Retry</Button>
          </div>
        </Alert>
      ) : null}

      {hiddenCount > 0 ? (
        <Alert variant="info">
          {hiddenCount === 1
            ? '1 auditor election is currently hidden because its RPC or contract is unavailable.'
            : `${hiddenCount} auditor elections are currently hidden because their RPC or contract is unavailable.`}
        </Alert>
      ) : null}

      {!error && elections.length === 0 ? (
        <Alert variant="warning">No live auditor elections are currently available for this account.</Alert>
      ) : null}

      {isLoading && elections.length > 0 ? <Spinner inline text="Refreshing auditor elections..." /> : null}

      {elections.length > 0 ? (
        <div className="grid gap-4 lg:grid-cols-2">
          {elections.map((election) => (
            <article
              key={election.portalElectionId}
              className="rounded-2xl border border-white/[0.08] bg-[linear-gradient(180deg,rgba(17,17,19,0.98),rgba(8,8,10,0.98))] p-5 transition-all duration-200 hover:border-blue-400/25 hover:shadow-[0_18px_60px_rgba(37,99,235,0.10)]"
            >
              <div className="flex items-start justify-between gap-4">
                <div className="space-y-2">
                  <div className={statePillClass(election.effectiveState)}>
                    {election.effectiveState}
                  </div>
                  <div>
                    <h2 className="text-lg font-semibold text-white">{election.title}</h2>
                    <p className="mt-1 text-sm text-zinc-400">
                      chainId {election.chainId ?? 'n/a'} · auditor access
                    </p>
                  </div>
                </div>

                <Button variant="primary" size="sm" onClick={() => onSelect(election)}>
                  Open audit
                </Button>
              </div>

              <dl className="mt-5 grid gap-3 text-sm text-zinc-300 sm:grid-cols-2">
                <MetaRow label="Open" value={formatDateTime(election.openTime)} />
                <MetaRow label="Close" value={formatDateTime(election.closeTime)} />
                <MetaRow label="Portal Election ID" value={election.portalElectionId} mono />
                <MetaRow label="Contract" value={election.electionContract ?? '-'} mono />
                <MetaRow label="Verifier" value={election.verifierContract ?? '-'} mono />
                <MetaRow label="RPC" value={election.rpcUrl ?? '-'} mono />
              </dl>
            </article>
          ))}
        </div>
      ) : null}
    </PageLayout>
  )
}

function statePillClass(state: string): string {
  const base = 'inline-flex rounded-full border px-2.5 py-1 text-[10px] font-medium uppercase tracking-[0.18em]'
  if (state === 'VOTING' || state === 'VotingOpen') {
    return `${base} border-emerald-700/50 bg-emerald-950/25 text-emerald-200`
  }
  if (state === 'TALLYING' || state === 'VotingClosed') {
    return `${base} border-blue-700/50 bg-blue-950/25 text-blue-200`
  }
  if (state === 'CLOSED' || state === 'TallyFinalized') {
    return `${base} border-zinc-600/50 bg-zinc-900/60 text-zinc-200`
  }
  if (state === 'CONFIGURING' || state === 'SCHEDULED' || state === 'Pending') {
    return `${base} border-amber-700/50 bg-amber-950/25 text-amber-200`
  }
  return `${base} border-white/10 bg-white/5 text-zinc-300`
}

function MetaRow({ label, value, mono = false }: { readonly label: string; readonly value: string; readonly mono?: boolean }) {
  const isLong = value.length > 30
  return (
    <div className="rounded-2xl border border-white/8 bg-white/[0.03] px-4 py-3">
      <dt className="text-[10px] font-medium uppercase tracking-[0.2em] text-zinc-500">{label}</dt>
      <dd className={`mt-1.5 break-all text-sm text-white ${mono ? 'font-mono' : ''}`.trim()}>
        {isLong ? (
          <details className="group">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2">
              <span className="truncate">{value.slice(0, 14)}...{value.slice(-10)}</span>
              <span className="rounded-full border border-blue-500/30 bg-blue-500/10 px-2 py-0.5 font-sans text-[10px] uppercase tracking-[0.14em] text-blue-200 group-open:hidden">Full</span>
              <span className="hidden rounded-full border border-white/10 bg-white/5 px-2 py-0.5 font-sans text-[10px] uppercase tracking-[0.14em] text-zinc-400 group-open:inline">Hide</span>
            </summary>
            <span className="mt-2 block rounded-xl border border-white/[0.08] bg-black/30 p-2 text-xs leading-5">{value}</span>
          </details>
        ) : value}
      </dd>
    </div>
  )
}

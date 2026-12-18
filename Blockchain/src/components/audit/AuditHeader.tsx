import { BrandMark } from '@isego/ui'
import { shortHex, formatTimestampMs } from '../../lib/auditFormat'

interface AuditHeaderProps {
  readonly status: 'live' | 'error' | 'loading'
  readonly statusText: string
  readonly electionTitle: string
  readonly electionState: string
  readonly chainId: string | null
  readonly rpcPath: string | null
  readonly generatedAt: number | null
  readonly contractAddress: string | null
  readonly verifierAddress: string | null
}

export function AuditHeader({
  status,
  statusText,
  electionTitle,
  electionState,
  chainId,
  rpcPath,
  generatedAt,
  contractAddress,
  verifierAddress,
}: AuditHeaderProps) {
  const dotClassName = status === 'live'
    ? 'bg-emerald-400 shadow-[0_0_0_6px_rgba(74,222,128,0.15)]'
    : status === 'error'
      ? 'bg-red-400 shadow-[0_0_0_6px_rgba(248,113,113,0.15)]'
      : 'bg-zinc-500 shadow-[0_0_0_6px_rgba(113,113,122,0.15)]'

  return (
    <div className="grid gap-4 xl:grid-cols-[1.7fr_1fr]">
      <div className="landing-panel rounded-[1.75rem] p-6 sm:p-8">
        <div className="flex items-start gap-4">
          <BrandMark className="h-14 w-14 sm:h-16 sm:w-16" />
          <div className="space-y-4">
            <div className="inline-flex items-center rounded-full border border-white/10 bg-white/5 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.24em] text-zinc-400">
              On-chain watcher
            </div>
            <div className="space-y-3">
              <p className="text-xs font-semibold uppercase tracking-[0.3em] text-zinc-500">ISEGO</p>
              <h1 className="max-w-3xl text-3xl font-semibold tracking-tight text-white sm:text-5xl">
                {electionTitle}
              </h1>
              <p className="max-w-3xl text-sm leading-6 text-zinc-400 sm:text-base">
                Watch the live blockchain state for this audited election with the same visual language used by
                the main ISEGO frontend. Inspect blocks, transactions, events, mempool pressure and contract health
                from a consistent snapshot.
              </p>

              <div className="flex flex-wrap gap-2 text-xs text-zinc-300">
                <span className={statePillClass(electionState)}>State: {electionState}</span>
                <span className="rounded-full border border-blue-500/20 bg-blue-500/10 px-3 py-1 text-blue-100">Chain ID: {chainId ?? 'n/a'}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="landing-panel rounded-[1.75rem] p-6">
        <div className="space-y-5">
          <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-sm text-zinc-200">
            <span className={`h-2.5 w-2.5 rounded-full ${dotClassName}`} />
            {statusText}
          </div>
          
          <div className="space-y-3 text-sm text-zinc-400">
            <MetaRow label="RPC" value={rpcPath ?? '-'} mono />
            <MetaRow label="Last snapshot" value={formatTimestampMs(generatedAt)} />
            <MetaRow label="Voting contract" value={shortHex(contractAddress, 10)} mono />
            <MetaRow label="Verifier" value={shortHex(verifierAddress, 10)} mono />
          </div>
        </div>
      </div>
    </div>
  )
}

function statePillClass(state: string): string {
  const base = 'rounded-full border px-3 py-1'
  if (state === 'VOTING' || state === 'VotingOpen') {
    return `${base} border-emerald-700/50 bg-emerald-950/25 text-emerald-200`
  }
  if (state === 'TALLYING' || state === 'VotingClosed') {
    return `${base} border-blue-700/50 bg-blue-950/25 text-blue-200`
  }
  if (state === 'CONFIGURING' || state === 'SCHEDULED' || state === 'Pending') {
    return `${base} border-amber-700/50 bg-amber-950/25 text-amber-200`
  }
  if (state === 'CLOSED' || state === 'TallyFinalized') {
    return `${base} border-zinc-600/50 bg-zinc-900/60 text-zinc-200`
  }
  return `${base} border-white/10 bg-white/5 text-zinc-300`
}

function MetaRow({ label, value, mono = false }: { readonly label: string; readonly value: string; readonly mono?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-white/8 pb-3 last:border-b-0 last:pb-0">
      <span className="text-zinc-500">{label}</span>
      <strong className={`max-w-[60%] break-all text-right text-white ${mono ? 'font-mono text-xs' : ''}`.trim()}>{value}</strong>
    </div>
  )
}

import { shortHex } from '../../lib/auditFormat'
import type { EventSummary } from '../../lib/dashboard'

export function AuditEventsFeed({ rows }: { readonly rows: readonly EventSummary[] }) {
  if (rows.length === 0) {
    return <p className="text-sm text-zinc-500">No recent contract events were detected.</p>
  }

  return (
    <div className="divide-y divide-white/[0.05] overflow-hidden rounded-xl border border-white/[0.06] bg-[#090909]">
      {rows.map((event) => (
        <EventRow key={`${event.transactionHash}-${event.logIndex}`} event={event} />
      ))}
    </div>
  )
}

function EventRow({ event }: { readonly event: EventSummary }) {
  return (
    <details className="group">
      <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 hover:bg-white/[0.02]">
        <span className="w-44 shrink-0">
          <span className="inline-flex rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-400">
            {event.name}
          </span>
        </span>
        <span className="w-20 shrink-0 font-mono text-xs text-zinc-500">#{event.blockNumber}</span>
        <span className="flex-1 truncate text-sm text-zinc-300">{event.summary}</span>
        <span className="hidden shrink-0 font-mono text-xs text-zinc-600 md:block">
          {shortHex(event.transactionHash, 8)}
        </span>
        <svg
          className="h-3.5 w-3.5 shrink-0 text-zinc-600 transition-transform group-open:rotate-180"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
        </svg>
      </summary>
      <div className="border-t border-white/[0.04] bg-black/20 px-4 pb-4 pt-3">
        <dl className="divide-y divide-white/[0.04]">
          {Object.entries(event.details).map(([key, value]) => (
            <div key={key} className="flex gap-4 py-2">
              <dt className="w-32 shrink-0 pt-0.5 text-[10px] font-medium uppercase tracking-[0.14em] text-zinc-500">
                {key}
              </dt>
              <dd className="min-w-0 flex-1">
                <EventValue value={Array.isArray(value) ? `[${value.join(', ')}]` : String(value)} />
              </dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 font-mono text-[10px] text-zinc-600">
          tx {event.transactionHash} · log {event.logIndex}
        </p>
      </div>
    </details>
  )
}

function EventValue({ value }: { readonly value: string }) {
  if (value.length <= 36) {
    return <span className="break-all font-mono text-xs text-zinc-200">{value}</span>
  }

  return (
    <details className="group/v">
      <summary className="flex cursor-pointer list-none items-center gap-2">
        <span className="font-mono text-xs text-zinc-200">
          {value.slice(0, 14)}...{value.slice(-10)}
        </span>
        <span className="rounded-full border border-blue-500/30 bg-blue-500/10 px-1.5 py-0.5 font-sans text-[9px] uppercase tracking-[0.14em] text-blue-200 group-open/v:hidden">
          Full
        </span>
        <span className="hidden rounded-full border border-white/10 bg-white/5 px-1.5 py-0.5 font-sans text-[9px] uppercase tracking-[0.14em] text-zinc-400 group-open/v:inline">
          Hide
        </span>
      </summary>
      <span className="mt-1.5 block break-all rounded-lg border border-white/[0.08] bg-black/30 p-2 font-mono text-xs leading-5 text-zinc-200">
        {value}
      </span>
    </details>
  )
}

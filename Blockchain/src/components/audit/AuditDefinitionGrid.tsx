interface DefinitionItem {
  readonly label: string
  readonly value: string
  readonly mono?: boolean
}

export function AuditDefinitionGrid({ items }: { readonly items: readonly DefinitionItem[] }) {
  if (items.length === 0) {
    return <p className="py-2 text-sm text-zinc-500">No data is available.</p>
  }

  return (
    <dl className="divide-y divide-white/[0.05]">
      {items.map((item) => (
        <div key={item.label} className="flex items-baseline gap-4 py-2.5">
          <dt className="w-36 shrink-0 text-xs font-medium text-zinc-500">{item.label}</dt>
          <dd className="min-w-0 flex-1">
            <AuditValue value={item.value} mono={item.mono} />
          </dd>
        </div>
      ))}
    </dl>
  )
}

function AuditValue({ value, mono = false }: { readonly value: string; readonly mono?: boolean }) {
  const isLong = value.length > 36
  if (!isLong) {
    return <p className={`break-words text-sm text-white ${mono ? 'font-mono' : ''}`.trim()}>{value}</p>
  }

  return (
    <details className="group">
      <summary className="flex cursor-pointer list-none items-center gap-3">
        <span className={`min-w-0 truncate text-sm text-white ${mono ? 'font-mono' : ''}`.trim()}>
          {value.slice(0, 18)}...{value.slice(-12)}
        </span>
        <span className="shrink-0 rounded-full border border-blue-500/30 bg-blue-500/10 px-2 py-0.5 text-[10px] font-medium uppercase tracking-[0.14em] text-blue-200 group-open:hidden">
          Full
        </span>
        <span className="hidden shrink-0 rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] font-medium uppercase tracking-[0.14em] text-zinc-400 group-open:inline">
          Hide
        </span>
      </summary>
      <p className={`mt-2 break-all rounded-xl border border-white/[0.08] bg-black/30 p-3 text-xs leading-5 text-zinc-200 ${mono ? 'font-mono' : ''}`.trim()}>
        {value}
      </p>
    </details>
  )
}

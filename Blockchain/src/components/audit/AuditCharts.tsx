interface ChartBar {
  readonly label: string
  readonly value: number
  readonly display: string
}

export function AuditBars({ bars, warm = false }: { readonly bars: readonly ChartBar[]; readonly warm?: boolean }) {
  if (bars.length === 0) {
    return <p className="text-sm text-zinc-500">No blocks are available for this chart yet.</p>
  }

  const maxValue = Math.max(...bars.map((bar) => bar.value), 1)

  return (
    <div className="grid min-h-[220px] grid-cols-[repeat(auto-fit,minmax(32px,1fr))] items-end gap-2 pt-3">
      {bars.map((bar) => {
        const height = Math.max(8, (bar.value / maxValue) * 100)
        return (
          <div key={bar.label} className="grid justify-items-center gap-2">
            <div className="font-mono text-xs font-semibold text-zinc-400">{bar.display}</div>
            <div className="flex h-44 w-full items-end rounded-xl border border-white/8 bg-[#0d0d0d] p-1.5">
              <div
                className={`w-full rounded-md ${warm ? 'bg-[linear-gradient(180deg,#fbbf24_0%,#d97706_100%)]' : 'bg-[linear-gradient(180deg,#60a5fa_0%,#2563eb_100%)]'}`}
                style={{ height: `${height}%` }}
              />
            </div>
            <div className="text-[10px] uppercase tracking-[0.16em] text-zinc-600">{bar.label}</div>
          </div>
        )
      })}
    </div>
  )
}

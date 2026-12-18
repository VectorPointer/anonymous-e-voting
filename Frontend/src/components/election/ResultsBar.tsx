interface ResultsBarProps
{
  options: string[]
  results: Record<string, number>
  totalVotes: number
}

const BAR_COLORS = [
  'bg-white/90',
  'bg-blue-400/80',
  'bg-emerald-400/80',
  'bg-amber-400/80',
  'bg-purple-400/80',
  'bg-rose-400/80',
  'bg-cyan-400/80',
  'bg-orange-400/80',
]

export function ResultsBar({ options, results, totalVotes }: ResultsBarProps)
{
  const total = totalVotes || 1
  const maxCount = Math.max(...options.map((o) => results[o] ?? 0), 1)

  return (
    <div className="space-y-4">
      {options.map((option, index) =>
      {
        const count = results[option] ?? 0
        const pct = Math.round((count / total) * 100)
        const isWinner = count === maxCount && count > 0
        const barColor = BAR_COLORS[index % BAR_COLORS.length]

        return (
          <div key={option} className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-3">
              <span className={`text-sm ${isWinner ? 'font-semibold text-white' : 'text-zinc-300'}`}>
                {option}
              </span>
              <span className="shrink-0 tabular-nums text-sm text-zinc-400">
                {count} <span className="text-zinc-600">({pct}%)</span>
              </span>
            </div>
            <div className="h-2 rounded-full bg-white/5 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-700 ease-out ${barColor}`}
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        )
      })}

      <p className="pt-1 text-xs text-zinc-600">
        {totalVotes} {totalVotes === 1 ? 'vote' : 'votes'} total
      </p>
    </div>
  )
}

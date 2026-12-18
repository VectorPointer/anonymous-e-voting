export type AdminTab = 'overview' | 'configuration' | 'team' | 'census' | 'crypto'

const TABS: { id: AdminTab; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'configuration', label: 'Configuration' },
  { id: 'team', label: 'Team' },
  { id: 'census', label: 'Census' },
  { id: 'crypto', label: 'Cryptography' },
]

interface Props {
  active: AdminTab
  onChange: (tab: AdminTab) => void
}

export function AdminTabBar({ active, onChange }: Props)
{
  return (
    <div className="flex gap-1 overflow-x-auto rounded-xl border border-white/[0.06] bg-[#0a0a0b] p-1">
      {TABS.map((tab) => (
        <button
          key={tab.id}
          onClick={() => onChange(tab.id)}
          className={`shrink-0 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors ${
            active === tab.id
              ? 'bg-white/[0.08] text-white'
              : 'text-zinc-500 hover:text-zinc-300'
          }`}
        >
          {tab.label}
        </button>
      ))}
    </div>
  )
}

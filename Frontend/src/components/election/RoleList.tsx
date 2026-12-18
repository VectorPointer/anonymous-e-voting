import type { RoleUser } from '../../types'
import { formatEuropeanDateTime } from '../../lib/dates'

interface RoleListProps
{
  title: string
  users: RoleUser[] | undefined
  onRemove?: (user: RoleUser) => void
  emptyMessage: string
}

export function RoleList({ title, users, onRemove, emptyMessage }: RoleListProps)
{
  return (
    <div className="space-y-2">
      <h3 className="text-[10px] font-medium text-zinc-500 uppercase tracking-[0.2em]">{title}</h3>
      {users && users.length > 0 ? (
        <div className="divide-y divide-white/[0.04]">
          {users.map((user) => (
            <div key={`${user.userId}-${user.role}`} className="flex items-center justify-between gap-4 py-2.5">
              <div className="min-w-0">
                <p className="truncate text-sm text-zinc-200">{user.email}</p>
                <p className="text-xs text-zinc-600">
                  {user.name || 'No display name'}
                  {user.isCreator ? ' \u00B7 creator' : ''}
                  {user.role === 'VOTER' && user.hasVoted
                    ? ` \u00B7 voted${user.votedAt ? ` on ${formatEuropeanDateTime(user.votedAt)}` : ''}`
                    : ''}
                </p>
              </div>
              {onRemove && !user.isCreator && (
                <button
                  onClick={() => onRemove(user)}
                  className="shrink-0 rounded-lg border border-transparent px-2 py-1 text-xs text-zinc-600 transition-colors hover:border-red-900/40 hover:bg-red-950/30 hover:text-red-400"
                >
                  Remove
                </button>
              )}
            </div>
          ))}
        </div>
      ) : (
        <p className="text-sm text-zinc-600">{emptyMessage}</p>
      )}
    </div>
  )
}

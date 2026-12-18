import { Button } from '@isego/ui'
import type { TransactionSummary } from '../../lib/dashboard'
import { shortHex } from '../../lib/auditFormat'

interface AuditTransactionsTableProps {
  readonly rows: readonly TransactionSummary[]
  readonly onSelect: (transaction: TransactionSummary) => void
  readonly emptyMessage?: string
}

export function AuditTransactionsTable({
  rows,
  onSelect,
  emptyMessage = 'No transactions match the current filters.',
}: AuditTransactionsTableProps) {
  if (rows.length === 0) {
    return <p className="text-sm text-zinc-500">{emptyMessage}</p>
  }

  return (
    <div className="space-y-2">
      <p className="text-xs text-zinc-600">
        <span className="font-medium text-zinc-500">From</span> = wallet that submitted the tx (voter / relayer).{' '}
        <span className="font-medium text-zinc-500">To</span> = contract that received the call.
      </p>
      <div className="overflow-auto rounded-xl border border-white/[0.06] bg-[#090909]">
        <table className="min-w-full border-collapse text-left text-sm">
          <thead className="sticky top-0 bg-[#0b0b0b] text-[10px] uppercase tracking-[0.18em] text-zinc-500">
            <tr>
              <th className="px-3 py-3 font-medium">View</th>
              <th className="px-3 py-3 font-medium">Status</th>
              <th className="px-3 py-3 font-medium">Block</th>
              <th className="px-3 py-3 font-medium">From</th>
              <th className="px-3 py-3 font-medium">To</th>
              <th className="px-3 py-3 font-medium">Function</th>
              <th className="px-3 py-3 font-medium">Hash</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.hash} className="border-t border-white/[0.04] text-zinc-300">
                <td className="px-3 py-3">
                  <Button size="sm" variant="secondary" type="button" onClick={() => onSelect(row)}>Inspect</Button>
                </td>
                <td className="px-3 py-3">
                  <span className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-medium uppercase tracking-[0.14em] ${row.status === 1 ? 'border-emerald-800/50 bg-emerald-950/30 text-emerald-200' : 'border-red-900/50 bg-red-950/30 text-red-200'}`.trim()}>
                    {row.status === 1 ? 'Success' : 'Reverted'}
                  </span>
                </td>
                <td className="px-3 py-3 tabular-nums">{row.blockNumber}</td>
                <td className="px-3 py-3 font-mono text-xs text-zinc-400" title={row.from ?? undefined}>
                  {shortHex(row.from ?? '-', 8)}
                </td>
                <td className="px-3 py-3 font-mono text-xs text-zinc-400" title={row.to ?? undefined}>
                  {shortHex(row.to ?? '-', 8)}
                </td>
                <td className="px-3 py-3 text-white">{row.functionName}</td>
                <td className="px-3 py-3 font-mono text-xs text-zinc-400">{shortHex(row.hash, 12)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

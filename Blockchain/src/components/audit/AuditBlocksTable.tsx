import { Button } from '@isego/ui'
import type { BlockSummary } from '../../lib/dashboard'
import { formatTimestampSeconds, shortHex } from '../../lib/auditFormat'

interface AuditBlocksTableProps {
  readonly rows: readonly BlockSummary[]
  readonly onSelect: (block: BlockSummary) => void
  readonly emptyMessage?: string
}

export function AuditBlocksTable({ rows, onSelect, emptyMessage = 'No blocks match the current filters.' }: AuditBlocksTableProps) {
  if (rows.length === 0) {
    return <p className="text-sm text-zinc-500">{emptyMessage}</p>
  }

  return (
    <div className="overflow-auto rounded-2xl border border-white/8 bg-[#090909]">
      <table className="min-w-full border-collapse text-left text-sm">
        <thead className="sticky top-0 bg-[#0b0b0b] text-[10px] uppercase tracking-[0.18em] text-zinc-500">
          <tr>
            <th className="px-3 py-3 font-medium">View</th>
            <th className="px-3 py-3 font-medium">Block</th>
            <th className="px-3 py-3 font-medium">Timestamp</th>
            <th className="px-3 py-3 font-medium">Txs</th>
            <th className="px-3 py-3 font-medium">Gas</th>
            <th className="px-3 py-3 font-medium">Hash</th>
          </tr>
        </thead>
        <tbody>
          {[...rows].reverse().map((row) => (
            <tr key={row.hash} className="border-t border-white/6 text-zinc-300">
              <td className="px-3 py-3"><Button size="sm" variant="secondary" type="button" onClick={() => onSelect(row)}>Inspect</Button></td>
              <td className="px-3 py-3 font-semibold text-white">{row.number}</td>
              <td className="px-3 py-3">{formatTimestampSeconds(row.timestamp)}</td>
              <td className="px-3 py-3">{row.transactionCount}</td>
              <td className="px-3 py-3">{row.gasUsed.toLocaleString('en-GB')} / {row.gasLimit.toLocaleString('en-GB')}</td>
              <td className="px-3 py-3 font-mono text-xs text-zinc-400">{shortHex(row.hash, 12)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

import { Button } from '@isego/ui'

interface AuditDetailDialogProps {
  readonly title: string
  readonly payload: unknown
  readonly onClose: () => void
}

export function AuditDetailDialog({ title, payload, onClose }: AuditDetailDialogProps) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 px-4 py-6 backdrop-blur-sm" onClick={(event) => {
      if (event.target === event.currentTarget) {
        onClose()
      }
    }}>
      <section className="grid max-h-[86vh] w-full max-w-5xl grid-rows-[auto_1fr] overflow-hidden rounded-3xl border border-white/10 bg-[#090909] shadow-[0_30px_90px_rgba(0,0,0,0.42)]">
        <header className="flex items-center justify-between gap-4 border-b border-white/8 bg-[#0c0c0c] px-5 py-4">
          <h3 className="font-mono text-sm uppercase tracking-[0.2em] text-zinc-400">{title}</h3>
          <Button variant="secondary" type="button" onClick={onClose}>Close</Button>
        </header>
        <pre className="overflow-auto bg-[#070707] p-5 font-mono text-xs leading-6 text-zinc-300">
          {JSON.stringify(payload, null, 2)}
        </pre>
      </section>
    </div>
  )
}

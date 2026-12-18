interface Props {
  label: string
  value: string | number | null | undefined
  mono?: boolean
}

export function HashField({ label, value, mono = true }: Props)
{
  return (
    <div className="rounded-xl border border-white/8 bg-[#0b0b0c] p-4">
      <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-zinc-600">{label}</p>
      <p className={`mt-1.5 break-all text-xs ${mono ? 'font-mono text-zinc-300' : 'text-zinc-300'}`}>
        {value ?? '\u2014'}
      </p>
    </div>
  )
}

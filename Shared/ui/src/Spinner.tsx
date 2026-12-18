interface SpinnerProps
{
  /** Loading message displayed below the spinner */
  text?: string
  className?: string
  /** When true, renders inline without min-h-screen wrapper */
  inline?: boolean
}

export function Spinner({ text = 'Loading...', className = '', inline = false }: SpinnerProps)
{
  const wrapperClass = inline
    ? `flex flex-col items-center justify-center gap-3 py-8 ${className}`
    : `min-h-screen bg-black flex flex-col items-center justify-center gap-3 ${className}`

  return (
    <div className={wrapperClass}>
      <div className="w-6 h-6 border-2 border-zinc-700 border-t-zinc-300 rounded-full animate-spin" />
      <p className="text-zinc-500 text-sm">{text}</p>
    </div>
  )
}

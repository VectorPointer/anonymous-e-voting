import type { InputHTMLAttributes, TextareaHTMLAttributes } from 'react'

interface InputProps extends InputHTMLAttributes<HTMLInputElement>
{
  label?: string
  hint?: string
  error?: string | null
}

const INPUT_CLASSES =
  'w-full rounded-xl border bg-[#0b0b0c] px-3.5 py-2.5 text-sm text-white placeholder-zinc-600 transition-colors focus:outline-none'

function inputClassName(error?: string | null, className = ''): string
{
  const borderClasses = error
    ? 'border-red-800/80 focus:border-red-500'
    : 'border-white/10 focus:border-white/30'

  return `${INPUT_CLASSES} ${borderClasses} ${className}`.trim()
}

export function Input({ label, hint, error, id, className = '', ...rest }: InputProps)
{
  if (!label)
  {
    return (
      <input
        id={id}
        aria-invalid={Boolean(error)}
        className={inputClassName(error, className)}
        {...rest}
      />
    )
  }

  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm text-zinc-300">
        {label}
      </label>
      <input
        id={id}
        aria-invalid={Boolean(error)}
        className={inputClassName(error, className)}
        {...rest}
      />
      {error ? (
        <p className="text-xs text-red-400">{error}</p>
      ) : hint ? (
        <p className="text-xs text-zinc-500">{hint}</p>
      ) : null}
    </div>
  )
}

interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement>
{
  label?: string
  hint?: string
  error?: string | null
}

export function Textarea({ label, hint, error, id, className = '', ...rest }: TextareaProps)
{
  if (!label)
  {
    return (
      <textarea
        id={id}
        aria-invalid={Boolean(error)}
        className={`${inputClassName(error, className)} resize-none`}
        {...rest}
      />
    )
  }

  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm text-zinc-300">
        {label}
      </label>
      <textarea
        id={id}
        aria-invalid={Boolean(error)}
        className={`${inputClassName(error, className)} resize-none`}
        {...rest}
      />
      {error ? (
        <p className="text-xs text-red-400">{error}</p>
      ) : hint ? (
        <p className="text-xs text-zinc-500">{hint}</p>
      ) : null}
    </div>
  )
}

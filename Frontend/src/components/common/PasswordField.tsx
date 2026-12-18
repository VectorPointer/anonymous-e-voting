import { useId, useState } from 'react'
import type { InputHTMLAttributes } from 'react'

interface PasswordFieldProps extends InputHTMLAttributes<HTMLInputElement>
{
  label?: string
  hint?: string
  error?: string | null
  showLabel?: string
  hideLabel?: string
}

const INPUT_CLASSES =
  'w-full rounded-xl border bg-[#0b0b0c] px-3.5 py-2.5 pr-16 text-sm text-white placeholder-zinc-600 transition-colors focus:outline-none'

function inputClassName(error?: string | null, className = ''): string
{
  const borderClasses = error
    ? 'border-red-800/80 focus:border-red-500'
    : 'border-white/10 focus:border-white/30'

  return `${INPUT_CLASSES} ${borderClasses} ${className}`.trim()
}

export function PasswordField(
  {
    label,
    hint,
    error,
    id,
    className = '',
    showLabel = 'Show',
    hideLabel = 'Hide',
    ...rest
  }: PasswordFieldProps,
)
{
  const generatedId = useId().replace(/:/g, '')
  const inputId = id ?? generatedId
  const [isVisible, setIsVisible] = useState(false)

  return (
    <div className="space-y-1.5">
      {label && (
        <label htmlFor={inputId} className="block text-sm text-zinc-300">
          {label}
        </label>
      )}

      <div className="relative">
        <input
          id={inputId}
          type={isVisible ? 'text' : 'password'}
          aria-invalid={Boolean(error)}
          className={inputClassName(error, className)}
          {...rest}
        />
        <button
          type="button"
          onClick={() => setIsVisible((value) => !value)}
          className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-zinc-500 transition-colors hover:text-zinc-300"
        >
          {isVisible ? hideLabel : showLabel}
        </button>
      </div>

      {error ? (
        <p className="text-xs text-red-400">{error}</p>
      ) : hint ? (
        <p className="text-xs text-zinc-500">{hint}</p>
      ) : null}
    </div>
  )
}

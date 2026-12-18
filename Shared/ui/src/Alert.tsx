import type { ReactNode } from 'react'

type AlertVariant = 'error' | 'success' | 'warning' | 'info'

interface AlertProps
{
  variant?: AlertVariant
  children: ReactNode
  className?: string
}

const VARIANT_CONFIG: Record<AlertVariant, { className: string; icon: string }> =
{
  error: {
    className: 'border-red-900/60 bg-red-950/30 text-red-200',
    icon: '\u2718',
  },
  success: {
    className: 'border-emerald-800/50 bg-emerald-950/25 text-emerald-200',
    icon: '\u2714',
  },
  warning: {
    className: 'border-amber-800/50 bg-amber-950/25 text-amber-200',
    icon: '\u26A0',
  },
  info: {
    className: 'border-blue-800/50 bg-blue-950/25 text-blue-200',
    icon: '\u2139',
  },
}

export function Alert({ variant = 'error', children, className = '' }: AlertProps)
{
  const config = VARIANT_CONFIG[variant]
  return (
    <div className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm leading-6 ${config.className} ${className}`}>
      <span className="mt-0.5 shrink-0 text-xs opacity-70">{config.icon}</span>
      <div className="min-w-0">{children}</div>
    </div>
  )
}

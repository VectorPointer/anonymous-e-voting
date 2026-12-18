import type { ReactNode } from 'react'

interface PageLayoutProps
{
  navbar?: ReactNode
  children: ReactNode
  maxWidth?: 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '3xl' | '4xl' | '5xl'
  className?: string
}

const MAX_WIDTH_CLASSES: Record<string, string> =
{
  sm: 'max-w-sm',
  md: 'max-w-md',
  lg: 'max-w-lg',
  xl: 'max-w-xl',
  '2xl': 'max-w-2xl',
  '3xl': 'max-w-3xl',
  '4xl': 'max-w-4xl',
  '5xl': 'max-w-5xl',
}

export function PageLayout({ navbar, children, maxWidth = '5xl', className = '' }: PageLayoutProps)
{
  return (
    <div className="min-h-screen bg-black text-white flex flex-col">
      <div className="pointer-events-none fixed inset-0 opacity-100">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_top,rgba(255,255,255,0.08),transparent_30%)]" />
        <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(255,255,255,0.03),transparent_20%,transparent_80%,rgba(255,255,255,0.02))]" />
        <div className="absolute inset-0 bg-[linear-gradient(135deg,rgba(255,255,255,0.02)_0%,transparent_40%,rgba(255,255,255,0.015)_100%)]" />
      </div>
      {navbar}
      <main className={`relative flex-1 px-4 sm:px-6 py-6 sm:py-8 ${MAX_WIDTH_CLASSES[maxWidth]} mx-auto w-full ${className}`}>
        {children}
      </main>
    </div>
  )
}

interface SectionProps
{
  title: string
  children: ReactNode
  description?: string
}

export function Section({ title, description, children }: SectionProps)
{
  return (
    <div className="space-y-3">
      <div>
        <h2 className="text-xs font-semibold text-zinc-500 tracking-[0.24em] uppercase">{title}</h2>
        {description && <p className="mt-1 text-xs text-zinc-600">{description}</p>}
      </div>
      <div className="rounded-2xl border border-white/[0.08] bg-[linear-gradient(180deg,rgba(17,17,19,0.98),rgba(8,8,10,0.98))] p-5 shadow-[0_18px_60px_rgba(0,0,0,0.4)]">
        {children}
      </div>
    </div>
  )
}

interface InfoCardProps
{
  label: string
  value: string
  subtle?: boolean
}

export function InfoCard({ label, value, subtle }: InfoCardProps)
{
  return (
    <div className="rounded-2xl border border-white/[0.06] bg-[linear-gradient(180deg,rgba(18,18,20,0.98),rgba(9,9,11,0.98))] px-4 py-3.5">
      <p className="text-[10px] font-medium uppercase tracking-[0.2em] text-zinc-500">{label}</p>
      <p className={`mt-1.5 text-base font-semibold tabular-nums ${subtle ? 'text-zinc-500' : 'text-white'}`}>{value}</p>
    </div>
  )
}

import type { ReactNode } from 'react'

interface LandingSectionProps
{
  id: string
  eyebrow: string
  title: string
  description: string
  children: ReactNode
  className?: string
}

export function LandingSection(
  {
    id,
    eyebrow,
    title,
    description,
    children,
    className = '',
  }: LandingSectionProps,
)
{
  return (
    <section id={id} className={`scroll-mt-32 ${className}`}>
      <div className="space-y-4">
        <p className="font-brand text-[11px] uppercase tracking-[0.34em] text-zinc-400">{eyebrow}</p>
        <div className="space-y-3">
          <h2 className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">{title}</h2>
          <p className="max-w-2xl text-sm leading-7 text-zinc-400 sm:text-base">{description}</p>
        </div>
      </div>

      <div className="mt-8">
        {children}
      </div>
    </section>
  )
}

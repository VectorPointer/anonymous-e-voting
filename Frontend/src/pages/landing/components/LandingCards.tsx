import type { ReactNode } from 'react'
import { StateBadge } from '../../../components'
import type { ElectionState } from '../../../types'

interface LandingFeatureCardProps
{
  eyebrow: string
  title: string
  description: string
  illustration: ReactNode
}

interface LandingProcessStepCardProps
{
  id: string
  title: string
  description: string
  state: ElectionState
}

export function LandingFeatureCard(
  {
    eyebrow,
    title,
    description,
    illustration,
  }: LandingFeatureCardProps,
)
{
  return (
    <article className="landing-panel landing-panel-interactive rounded-[1.75rem] p-5">
      <div className="landing-surface overflow-hidden rounded-[1.25rem] border border-white/8 p-3">
        {illustration}
      </div>
      <div className="mt-5 space-y-3">
        <p className="font-brand text-[11px] uppercase tracking-[0.3em] text-zinc-500">{eyebrow}</p>
        <h3 className="text-lg font-semibold text-white">{title}</h3>
        <p className="text-sm leading-6 text-zinc-400">{description}</p>
      </div>
    </article>
  )
}

export function LandingProcessStepCard(
  {
    id,
    title,
    description,
    state,
  }: LandingProcessStepCardProps,
)
{
  return (
    <article className="landing-panel landing-panel-interactive rounded-[1.5rem] p-4 sm:p-5">
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-start gap-4">
          <div className="landing-surface font-brand flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-white/10 text-sm font-semibold text-white">
            {id}
          </div>
          <div className="space-y-2">
            <h3 className="text-base font-semibold text-white">{title}</h3>
            <p className="text-sm leading-6 text-zinc-400">{description}</p>
          </div>
        </div>
        <StateBadge state={state} className="shrink-0" />
      </div>
    </article>
  )
}

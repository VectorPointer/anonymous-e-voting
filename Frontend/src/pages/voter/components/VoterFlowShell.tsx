import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { BrandLogo } from '../../../components'

interface VoterFlowShellProps
{
  title: string
  description?: string
  eyebrow?: string
  backHref?: string
  backLabel?: string
  children: ReactNode
}

export function VoterFlowShell(
  {
    title,
    description,
    eyebrow,
    backHref,
    backLabel,
    children,
  }: VoterFlowShellProps,
)
{
  return (
    <div className="min-h-screen bg-black px-4 py-8 text-white sm:px-6">
      <div className="mx-auto flex min-h-[calc(100vh-4rem)] w-full max-w-5xl items-center justify-center">
        <div className="grid w-full gap-8 lg:grid-cols-[0.92fr_1.08fr] lg:items-center">
          <div className="space-y-6">
            <BrandLogo size="lg" subtitle="Secure voting access" />

            <div className="space-y-4">
              {backHref && (
                <Link
                  to={backHref}
                  className="inline-flex text-xs uppercase tracking-[0.24em] text-zinc-500 transition-colors hover:text-zinc-300"
                >
                  {backLabel ?? '\u2190 Back'}
                </Link>
              )}

              {eyebrow && (
                <p className="font-brand text-[11px] uppercase tracking-[0.32em] text-zinc-400">
                  {eyebrow}
                </p>
              )}

              <div className="space-y-3">
                <h1 className="max-w-xl text-3xl font-semibold tracking-tight text-white sm:text-4xl">
                  {title}
                </h1>
                {description && (
                  <p className="max-w-lg text-sm leading-6 text-zinc-400 sm:text-base">
                    {description}
                  </p>
                )}
              </div>
            </div>
          </div>

          <div className="landing-panel rounded-[2rem] p-5 sm:p-6">
            {children}
          </div>
        </div>
      </div>
    </div>
  )
}

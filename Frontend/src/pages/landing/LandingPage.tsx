import { useNavigate } from 'react-router-dom'
import {
  AccessMatrixIllustration,
  AuditTrailIllustration,
  BrandLogo,
  Button,
  ElectionFlowIllustration,
  HeroSignalIllustration,
  WorkspaceRolesIllustration,
} from '../../components'
import { APP_ROUTES } from '../../lib/routes'
import { useSessionStore } from '../../store/sessionStore'
import {
  LANDING_FEATURES,
  LANDING_NAV_ITEMS,
  LANDING_PROCESS_STEPS,
} from './content'
import {
  LandingFeatureCard,
  LandingHeader,
  LandingProcessStepCard,
  LandingSection,
} from './components'

const FEATURE_ILLUSTRATIONS = [
  AccessMatrixIllustration,
  WorkspaceRolesIllustration,
  AuditTrailIllustration,
] as const

export function LandingPage()
{
  const navigate = useNavigate()
  const session = useSessionStore((state) => state.session)

  return (
    <div className="min-h-screen bg-black text-white">
      <div className="pointer-events-none fixed inset-0 opacity-100">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_left,rgba(255,255,255,0.08),transparent_26%)]" />
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_80%_18%,rgba(255,255,255,0.04),transparent_18%)]" />
        <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(255,255,255,0.02),transparent_24%,transparent_80%,rgba(255,255,255,0.015))]" />
      </div>

      <LandingHeader items={LANDING_NAV_ITEMS} />

      <main className="relative">
        <section className="mx-auto max-w-6xl px-4 pb-24 pt-16 sm:px-6 sm:pb-28 sm:pt-20">
          <div className="grid gap-12 lg:grid-cols-[1.04fr_0.96fr] lg:items-center">
            <div className="space-y-7">
              <div className="space-y-5">
                <p className="font-brand text-[11px] uppercase tracking-[0.34em] text-zinc-400">
                  Blockchain-secured voting
                </p>
                <div className="space-y-5">
                  <h1 className="max-w-3xl text-4xl font-semibold tracking-tight text-white sm:text-5xl lg:text-6xl">
                    Secure voting. Verifiable by design.
                  </h1>
                  <div className="flex flex-wrap gap-2">
                    {['Blockchain', 'Secure', 'Auditable'].map((label) => (
                      <span
                        key={label}
                        className="landing-surface inline-flex items-center font-brand rounded-full border border-white/10 px-3 py-1 text-[11px] uppercase tracking-[0.26em] text-zinc-400"
                      >
                        {label}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-3 sm:flex-row">
                <Button onClick={() => navigate(session ? APP_ROUTES.workspace : APP_ROUTES.register)}>
                  {session ? 'Open workspace' : 'Create election'}
                </Button>
                <Button variant="secondary" onClick={() => navigate(session ? APP_ROUTES.workspace : APP_ROUTES.login)}>
                  {session ? 'View elections' : 'Sign in'}
                </Button>
              </div>
            </div>

            <div className="relative">
              <div className="absolute -inset-6 rounded-[2.6rem] bg-[radial-gradient(circle,rgba(255,255,255,0.1),transparent_58%)] blur-3xl" />
              <div className="landing-panel relative rounded-[2rem] p-5 shadow-[0_26px_80px_rgba(0,0,0,0.42)] sm:p-6">
                <HeroSignalIllustration className="w-full" />
                <div className="mt-5 flex flex-wrap gap-2">
                  <span className="landing-surface inline-flex items-center rounded-full border border-white/10 px-3 py-1 text-xs text-zinc-400">
                    Protected access
                  </span>
                  <span className="landing-surface inline-flex items-center rounded-full border border-white/10 px-3 py-1 text-xs text-zinc-400">
                    Verified vote
                  </span>
                  <span className="landing-surface inline-flex items-center rounded-full border border-white/10 px-3 py-1 text-xs text-zinc-400">
                    Clear result
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>

        <div className="mx-auto max-w-6xl space-y-24 px-4 pb-24 sm:px-6 sm:pb-28">
          <LandingSection
            id="features"
            eyebrow="Features"
            title="Three layers for a reliable election flow."
            description="Access, operations and auditability stay readable without losing the stricter underlying model."
          >
            <div className="grid gap-5 lg:grid-cols-3">
              {LANDING_FEATURES.map((feature, index) =>
              {
                const Illustration = FEATURE_ILLUSTRATIONS[index]

                return (
                  <LandingFeatureCard
                    key={feature.title}
                    eyebrow={feature.eyebrow}
                    title={feature.title}
                    description={feature.description}
                    illustration={<Illustration className="w-full" />}
                  />
                )
              })}
            </div>
          </LandingSection>

          <LandingSection
            id="how-it-works"
            eyebrow="How it works"
            title="A short path from configuration to published results."
            description="The process is short, explicit and easy to scan from setup to final publication."
          >
            <div className="grid gap-6 lg:grid-cols-[1.08fr_0.92fr] lg:items-center">
              <div className="landing-panel rounded-[2rem] p-4 sm:p-6">
                <ElectionFlowIllustration className="w-full" />
              </div>
              <div className="space-y-3">
                {LANDING_PROCESS_STEPS.map((step) => (
                  <LandingProcessStepCard
                    key={step.id}
                    id={step.id}
                    title={step.title}
                    description={step.description}
                    state={step.state}
                  />
                ))}
              </div>
            </div>
          </LandingSection>

        </div>
      </main>

      <footer className="relative border-t border-[#1f1f1f] px-4 py-5 sm:px-6">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <BrandLogo size="sm" />
          <p className="text-sm text-zinc-500">
            Need custom integrations, dedicated auditors, or your own blockchain nodes?{' '}
            <a
              href="mailto:contact@isego.io"
              className="text-zinc-300 underline transition-colors duration-150 hover:text-white"
            >
              Contact us
            </a>
          </p>
        </div>
      </footer>
    </div>
  )
}

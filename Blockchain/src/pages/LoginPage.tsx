import { useState, type FormEvent } from 'react'
import { Alert, Button, Input, PageLayout, Section } from '@isego/ui'
import { BrandLockup } from '../components/layout/BrandLockup'

interface LoginPageProps {
  onSubmit: (email: string, password: string) => void
  error?: string | null
  isLoading?: boolean
}

export function LoginPage({ onSubmit, error, isLoading = false }: LoginPageProps) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    onSubmit(email.trim(), password)
  }

  return (
    <PageLayout maxWidth="5xl" className="py-10 sm:py-14">
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.25fr)_26rem] lg:items-stretch">
        <section className="landing-panel landing-surface rounded-[2rem] p-6 sm:p-8">
          <div className="space-y-6">
            <BrandLockup size="lg" subtitle="Auditor workspace" />

            <div className="space-y-4">
              <div className="inline-flex items-center rounded-full border border-white/10 bg-white/5 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.24em] text-zinc-400">
                On-chain watcher
              </div>

              <div className="space-y-3">
                <h1 className="max-w-3xl text-3xl font-semibold tracking-tight text-white sm:text-5xl">
                  Audit live elections without leaving the ISEGO product language.
                </h1>
                <p className="max-w-3xl text-sm leading-6 text-zinc-400 sm:text-base">
                  Sign in with the same platform account used in the main frontend. The workspace only exposes
                  elections where you are an auditor and the blockchain stack is currently reachable.
                </p>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <InfoTile title="Live RPC" description="Only responsive chains and deployed contracts are listed." />
              <InfoTile title="Contract state" description="Review on-chain counters, phases, roots and verifier data." />
              <InfoTile title="Block watcher" description="Inspect blocks, transactions, events and pending pool activity." />
            </div>
          </div>
        </section>

        <Section title="Sign In" description="Use the same credentials as the main ISEGO frontend.">
          <form onSubmit={handleSubmit} className="space-y-4">
            <Input
              id="email"
              type="email"
              label="Email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@example.com"
              autoComplete="email"
              required
            />

            <Input
              id="password"
              type="password"
              label="Password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="••••••••"
              autoComplete="current-password"
              required
            />

            {error ? <Alert variant="error">{error}</Alert> : null}

            <Button
              type="submit"
              variant="primary"
              className="w-full"
              isLoading={isLoading}
              loadingText="Signing in..."
            >
              Sign in
            </Button>
          </form>
        </Section>
      </div>
    </PageLayout>
  )
}

function InfoTile({ title, description }: { readonly title: string; readonly description: string }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-black/20 px-4 py-4">
      <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-zinc-500">{title}</p>
      <p className="mt-2 text-sm leading-6 text-zinc-300">{description}</p>
    </div>
  )
}

import { useEffect, useState } from 'react'
import type { ChangeEvent, FormEvent, ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { useSessionStore } from '../../store/sessionStore'
import { useAuthProviders } from '../../hooks'
import { PasswordField } from '../../components/common/PasswordField'
import { APP_ROUTES } from '../../lib/routes'

const INPUT_CLASSES =
  'w-full rounded-xl border border-white/10 bg-[#0b0b0c] px-3.5 py-2.5 text-sm text-white placeholder-zinc-600 transition-colors focus:outline-none focus:border-white/30'

type InlineAlertVariant = 'error' | 'warning'

const ALERT_CLASSES: Record<InlineAlertVariant, string> = {
  error: 'border-red-900/60 bg-red-950/30 text-red-200',
  warning: 'border-amber-800/50 bg-amber-950/25 text-amber-200',
}

function InlineAlert({ children, variant = 'error' }: { children: ReactNode; variant?: InlineAlertVariant })
{
  return (
    <div className={`rounded-xl border px-4 py-3 text-sm leading-6 ${ALERT_CLASSES[variant]}`}>
      {children}
    </div>
  )
}

// ──────────────────────────────────────────────────────────
// LoginPage — email/password authentication
// ──────────────────────────────────────────────────────────

export function LoginPage()
{
  // === BASE CASE
  const navigate = useNavigate()
  const loginFn = useSessionStore((s) => s.login)
  const isLoading = useSessionStore((s) => s.isLoading)
  const error = useSessionStore((s) => s.error)
  const session = useSessionStore((s) => s.session)
  const clearError = useSessionStore((s) => s.clearError)
  const providersQuery = useAuthProviders()

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')

  // === GENERAL CASE
  const handleSubmit = (event: FormEvent<HTMLFormElement>) =>
  {
    event.preventDefault()
    void loginFn(email, password)
  }

  const handleEmailChange = (event: ChangeEvent<HTMLInputElement>) =>
  {
    setEmail(event.target.value)
    clearError()
  }

  const handlePasswordChange = (event: ChangeEvent<HTMLInputElement>) =>
  {
    setPassword(event.target.value)
    clearError()
  }

  // NOTA: redirect to dashboard on successful login
  useEffect(() =>
  {
    if (session) navigate(APP_ROUTES.workspace)
  }, [session, navigate])

  const passwordProvider = providersQuery.data?.find((provider) => provider.id === 'password')
  const passwordEnabled = passwordProvider?.enabled ?? false
  const showPasswordUnavailable = providersQuery.isSuccess && !passwordEnabled
  const submitDisabled = isLoading || providersQuery.isLoading || !passwordEnabled
  const submitLabel = providersQuery.isLoading
    ? 'Loading sign-in...'
    : isLoading
      ? 'Signing in...'
      : 'Sign in'

  return (
    <div className="min-h-screen bg-black flex items-center justify-center p-4">
      <div className="max-w-md w-full space-y-6">
        <div className="text-center space-y-2">
          <h1 className="text-white text-sm font-semibold tracking-[0.25em]">ISEGO</h1>
          <p className="text-zinc-400 text-sm">Sign in to your account</p>
        </div>

        {providersQuery.error && (
          <InlineAlert>
            {providersQuery.error instanceof Error
              ? providersQuery.error.message
              : 'Could not load authentication options'}
          </InlineAlert>
        )}

        {showPasswordUnavailable && (
          <InlineAlert variant="warning">
            Email/password sign-in is currently unavailable.
          </InlineAlert>
        )}

        {error && <InlineAlert>{error}</InlineAlert>}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="email" className="block text-sm text-zinc-300">
              Email
            </label>
            <input
              id="email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={handleEmailChange}
              placeholder="you@example.com"
              className={INPUT_CLASSES}
            />
          </div>
          <PasswordField
            id="password"
            required
            autoComplete="current-password"
            value={password}
            onChange={handlePasswordChange}
            label="Password"
            placeholder="••••••••"
          />
          <button
            type="submit"
            disabled={submitDisabled}
            className="w-full cursor-pointer rounded-xl border border-white bg-white px-4 py-2 text-sm font-medium text-black transition-all duration-150 hover:bg-zinc-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/30 focus-visible:ring-offset-1 focus-visible:ring-offset-black disabled:cursor-not-allowed disabled:border-zinc-600 disabled:bg-zinc-600 disabled:text-zinc-400"
          >
            {submitLabel}
          </button>
        </form>

        <p className="text-center text-sm text-zinc-500">
          Don't have an account?{' '}
          <button
            type="button"
            onClick={() => navigate(APP_ROUTES.register)}
            className="text-zinc-300 hover:text-white transition-colors"
          >
            Create one
          </button>
        </p>
      </div>
    </div>
  )
}

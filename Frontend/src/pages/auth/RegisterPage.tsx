import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useSessionStore } from '../../store/sessionStore'
import { useAuthProviders } from '../../hooks'
import { Button, Input, Alert } from '../../components'
import { APP_ROUTES } from '../../lib/routes'

// ──────────────────────────────────────────────────────────
// RegisterPage — account creation
// ──────────────────────────────────────────────────────────

export function RegisterPage()
{
  // === BASE CASE
  const navigate = useNavigate()
  const registerFn = useSessionStore((s) => s.register)
  const isLoading = useSessionStore((s) => s.isLoading)
  const error = useSessionStore((s) => s.error)
  const session = useSessionStore((s) => s.session)
  const clearError = useSessionStore((s) => s.clearError)
  const providersQuery = useAuthProviders()

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')

  // === GENERAL CASE
  const handleSubmit = (e: React.FormEvent) =>
  {
    e.preventDefault()
    registerFn(email, password, name || undefined)
  }

  // NOTA: redirect to dashboard on successful registration
  useEffect(() =>
  {
    if (session) navigate(APP_ROUTES.workspace)
  }, [session, navigate])

  const passwordProvider = providersQuery.data?.find((provider) => provider.id === 'password')
  const passwordEnabled = passwordProvider?.enabled ?? false
  const showPasswordUnavailable = providersQuery.isSuccess && !passwordEnabled
  const submitDisabled = isLoading || providersQuery.isLoading || !passwordEnabled

  return (
    <div className="min-h-screen bg-black flex items-center justify-center p-4">
      <div className="max-w-md w-full space-y-6">
        <div className="text-center space-y-2">
          <h1 className="text-white text-sm font-semibold tracking-[0.25em]">ISEGO</h1>
          <p className="text-zinc-400 text-sm">Create your account</p>
        </div>

        {providersQuery.error && (
          <Alert>
            {providersQuery.error instanceof Error
              ? providersQuery.error.message
              : 'Could not load registration options'}
          </Alert>
        )}

        {showPasswordUnavailable && (
          <Alert variant="warning">
            Email/password registration is currently unavailable.
          </Alert>
        )}

        {error && <Alert>{error}</Alert>}

        <form onSubmit={handleSubmit} className="space-y-4">
          <Input
            id="name"
            type="text"
            value={name}
            onChange={(e) => { setName(e.target.value); clearError() }}
            label="Name (optional)"
            placeholder="Your name"
          />
          <Input
            id="reg-email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => { setEmail(e.target.value); clearError() }}
            label="Email"
            placeholder="you@example.com"
          />
          <Input
            id="reg-password"
            type="password"
            required
            minLength={8}
            maxLength={128}
            autoComplete="new-password"
            value={password}
            onChange={(e) => { setPassword(e.target.value); clearError() }}
            label="Password"
            placeholder="Minimum 8 characters"
          />
          <Button
            type="submit"
            disabled={submitDisabled}
            isLoading={isLoading || providersQuery.isLoading}
            loadingText={providersQuery.isLoading ? 'Loading registration...' : 'Creating account...'}
            className="w-full"
          >
            Create account
          </Button>
        </form>

        <p className="text-center text-sm text-zinc-500">
          Already have an account?{' '}
          <button
            onClick={() => navigate(APP_ROUTES.login)}
            className="text-zinc-300 hover:text-white transition-colors"
          >
            Sign in
          </button>
        </p>
      </div>
    </div>
  )
}

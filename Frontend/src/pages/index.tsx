// ──────────────────────────────────────────────────────────
// pages/index.tsx — barrel re-exports for all top-level pages
// ──────────────────────────────────────────────────────────

export { LandingPage } from './landing/LandingPage'
export { LoginPage } from './auth/LoginPage'
export { RegisterPage } from './auth/RegisterPage'

// ──────────────────────────────────────────────────────────
// NotFoundPage — 404 error page
// ──────────────────────────────────────────────────────────

export function NotFoundPage()
{
  return (
    <div className="min-h-screen bg-black flex items-center justify-center px-6">
      <div className="text-center space-y-4">
        <h1 className="text-2xl font-semibold text-white">Page not found.</h1>
        <p className="text-zinc-400 text-sm">The page you're looking for doesn't exist.</p>
        <a href="/" className="text-zinc-400 hover:text-white text-sm transition-colors duration-150">
          ← Back to home
        </a>
      </div>
    </div>
  )
}

// ──────────────────────────────────────────────────────────
// AccessDeniedPage — 403 access denied
// ──────────────────────────────────────────────────────────

export function AccessDeniedPage()
{
  return (
    <div className="min-h-screen bg-black flex items-center justify-center px-6">
      <div className="text-center space-y-4">
        <h1 className="text-2xl font-semibold text-white">Access denied.</h1>
        <p className="text-zinc-400 text-sm">You don't have permission to view this page.</p>
        <a href="/" className="text-zinc-400 hover:text-white text-sm transition-colors duration-150">
          ← Back to home
        </a>
      </div>
    </div>
  )
}

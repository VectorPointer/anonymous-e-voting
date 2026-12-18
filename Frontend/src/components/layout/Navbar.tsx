import { useNavigate } from 'react-router-dom'
import { useSessionStore } from '../../store/sessionStore'
import { APP_ROUTES } from '../../lib/routes'
import { BrandLogo } from '../common/BrandLogo'

// ──────────────────────────────────────────────────────────
// Navbar — sticky top navigation bar (responsive)
// ──────────────────────────────────────────────────────────

type NavbarVariant = 'dashboard' | 'detail'

interface NavbarProps
{
  variant?: NavbarVariant
  backHref?: string
  backLabel?: string
}

export function Navbar({ variant = 'dashboard', backHref, backLabel }: NavbarProps)
{
  const navigate = useNavigate()
  const session = useSessionStore((s) => s.session)
  const logout = useSessionStore((s) => s.logout)

  // === GENERAL CASE
  return (
    <nav className="sticky top-0 z-40 border-b border-white/8 bg-[linear-gradient(180deg,rgba(8,8,10,0.94),rgba(8,8,10,0.82))] px-4 sm:px-6 py-3 sm:py-4 backdrop-blur-xl">
      <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-3">
      {/* Left side */}
      {variant === 'detail' && backHref ? (
        <button
          onClick={() => navigate(backHref)}
          className="text-zinc-400 hover:text-white text-sm transition-colors min-w-0 truncate"
        >
          {backLabel ?? '\u2190 Back'}
        </button>
      ) : (
        <div className="shrink-0">
          <BrandLogo size="sm" subtitle="Election workspace" />
        </div>
      )}

      {/* Center (detail variant) */}
      {variant === 'detail' && (
        <div className="shrink-0 text-center">
          <BrandLogo size="sm" subtitle="Workspace" align="center" />
        </div>
      )}

      {variant === 'dashboard' && (
        <div className="flex items-center gap-2 sm:gap-4 min-w-0">
          <span className="text-zinc-500 text-xs sm:text-sm truncate min-w-0 hidden sm:inline">
            {session?.email}
          </span>
          <button
            onClick={async () =>
            {
              await logout()
              navigate(APP_ROUTES.login)
            }}
            className="text-zinc-400 hover:text-white text-xs sm:text-sm transition-colors duration-150 shrink-0"
          >
            Sign out
          </button>
        </div>
      )}

      {variant === 'detail' && <div className="w-16 sm:w-20 shrink-0" />}
      </div>
    </nav>
  )
}

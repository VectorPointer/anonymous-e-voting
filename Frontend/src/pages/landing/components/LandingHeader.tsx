import { useNavigate } from 'react-router-dom'
import { BrandLogo, Button } from '../../../components'
import { APP_ROUTES } from '../../../lib/routes'
import { useSessionStore } from '../../../store/sessionStore'
import type { LandingNavItem } from '../content'

interface LandingHeaderProps
{
  items: LandingNavItem[]
}

export function LandingHeader({ items }: LandingHeaderProps)
{
  const navigate = useNavigate()
  const session = useSessionStore((state) => state.session)

  return (
    <header className="sticky top-0 z-40 border-b border-white/8 bg-[linear-gradient(180deg,rgba(8,8,10,0.94),rgba(8,8,10,0.82))] backdrop-blur-xl">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
        <BrandLogo size="sm" />

        <nav className="landing-surface hidden items-center gap-2 rounded-full border border-white/8 px-2 py-1 md:flex">
          {items.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="rounded-full px-3 py-2 text-sm text-zinc-400 transition-colors hover:bg-white/[0.05] hover:text-white"
            >
              {item.label}
            </a>
          ))}
        </nav>

        <div className="flex items-center gap-2">
          {session ? (
            <Button size="sm" variant="secondary" onClick={() => navigate(APP_ROUTES.workspace)}>
              Workspace
            </Button>
          ) : (
            <>
              <button
                onClick={() => navigate(APP_ROUTES.login)}
                className="hidden text-sm text-zinc-400 transition-colors hover:text-white sm:inline-flex"
              >
                Sign in
              </button>
              <Button size="sm" onClick={() => navigate(APP_ROUTES.register)}>
                Start
              </Button>
            </>
          )}
        </div>
      </div>

      <div className="border-t border-white/6 md:hidden">
        <nav className="mx-auto flex max-w-6xl gap-2 overflow-x-auto px-4 py-3 sm:px-6">
          {items.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="landing-surface inline-flex shrink-0 items-center rounded-full border border-white/8 px-3 py-1.5 text-sm text-zinc-400 transition-colors hover:text-white"
            >
              {item.label}
            </a>
          ))}
        </nav>
      </div>
    </header>
  )
}

import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useSessionStore } from '../store/sessionStore'

// ──────────────────────────────────────────────────────────
// useAuthGuard — redirects to login if not authenticated
// Returns session info needed by protected pages
// ──────────────────────────────────────────────────────────

export function useAuthGuard()
{
  const navigate = useNavigate()
  const session = useSessionStore((s) => s.session)
  const isReady = useSessionStore((s) => s.isReady)
  const logout = useSessionStore((s) => s.logout)

  // 1.1. Redirect unauthenticated users to login
  useEffect(() =>
  {
    if (isReady && !session)
    {
      navigate('/login')
    }
  }, [isReady, session, navigate])

  return {
    session,
    isReady,
    isAuthenticated: isReady && !!session,
    logout,
  }
}

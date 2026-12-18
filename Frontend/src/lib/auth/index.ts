import * as authClient from '../../clients/authClient'
import { setStoredToken, clearStoredToken } from '../../clients/httpClient'
import type { AuthProviderId } from '../../types'

// ──────────────────────────────────────────────────────────
// Session types
// ──────────────────────────────────────────────────────────

export interface AuthSession {
  userId: string
  email: string
  name: string | null
  provider: AuthProviderId
  accessToken: string
  refreshToken: string
  accessTokenExpiresAt: string
  refreshTokenExpiresAt: string
}

// ──────────────────────────────────────────────────────────
// Session persistence (sessionStorage — cleared on tab close)
// ──────────────────────────────────────────────────────────

const SESSION_KEY = 'isego_session'

function saveSession(session: AuthSession): void {
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(session))
  setStoredToken(session.accessToken)
}

function clearSession(): void {
  sessionStorage.removeItem(SESSION_KEY)
  clearStoredToken()
}

function loadSession(): AuthSession | null {
  const raw = sessionStorage.getItem(SESSION_KEY)
  if (!raw) return null
  try {
    const session = JSON.parse(raw) as AuthSession
    if (!session.accessToken || !session.refreshToken || !session.userId) {
      clearSession()
      return null
    }
    setStoredToken(session.accessToken)
    return session
  } catch {
    clearSession()
    return null
  }
}

// ──────────────────────────────────────────────────────────
// Token expiration helpers
// ──────────────────────────────────────────────────────────

function isAccessTokenExpired(session: AuthSession): boolean {
  if (!session.accessTokenExpiresAt) return true
  // Consider expired 30s before actual expiry to cover network latency
  return new Date(session.accessTokenExpiresAt).getTime() - 30_000 < Date.now()
}

function isRefreshTokenExpired(session: AuthSession): boolean {
  if (!session.refreshTokenExpiresAt) return true
  return new Date(session.refreshTokenExpiresAt).getTime() < Date.now()
}

// ──────────────────────────────────────────────────────────
// Public API
// ──────────────────────────────────────────────────────────

export async function register(email: string, password: string, name?: string): Promise<AuthSession> {
  if (!email || !password || password.length < 8) {
    throw new Error('Email and password (min 8 chars) are required')
  }

  const result = await authClient.register(email, password, name)
  if (!result.ok) throw new Error(result.error.message)

  const session = responseToSession(result.value)
  saveSession(session)
  return session
}

export async function login(email: string, password: string): Promise<AuthSession> {
  if (!email || !password) {
    throw new Error('Email and password are required')
  }

  const result = await authClient.login(email, password)
  if (!result.ok) throw new Error(result.error.message)

  const session = responseToSession(result.value)
  saveSession(session)
  return session
}

export async function refreshSession(): Promise<AuthSession | null> {
  const current = loadSession()
  if (!current?.refreshToken) return null
  if (isRefreshTokenExpired(current)) {
    clearSession()
    return null
  }

  const result = await authClient.refresh(current.refreshToken)
  if (!result.ok) {
    clearSession()
    return null
  }

  const session = responseToSession(result.value)
  saveSession(session)
  return session
}

export async function initializeSession(): Promise<AuthSession | null> {
  const current = loadSession()
  if (!current) {
    clearSession()
    return null
  }

  // If access token is still valid, verify against backend
  if (!isAccessTokenExpired(current)) {
    const me = await authClient.getMe()
    if (me.ok) {
      const session: AuthSession = {
        ...current,
        email: me.value.email,
        name: me.value.name,
      }
      saveSession(session)
      return session
    }

    // If not a 401 it's a network/server error — keep session for now
    if (me.error.status !== 401) {
      return current
    }
  }

  // Access token expired or invalid — try refresh
  return refreshSession()
}

export async function logout(): Promise<void> {
  const current = loadSession()

  if (current) {
    // Best-effort server logout — don't fail if it errors
    await authClient.logout().catch(() => {})
  }

  clearSession()
}

export function getSession(): AuthSession | null {
  return loadSession()
}

export function needsRefresh(): boolean {
  const session = loadSession()
  if (!session) return false
  return isAccessTokenExpired(session) && !isRefreshTokenExpired(session)
}

// ──────────────────────────────────────────────────────────
// Helpers
// ──────────────────────────────────────────────────────────

function responseToSession(response: {
  accessToken: string
  refreshToken: string
  accessTokenExpiresAt: string
  refreshTokenExpiresAt: string
  user: { id: string; email: string; name: string | null }
  provider: AuthProviderId
}): AuthSession {
  return {
    userId: response.user.id,
    email: response.user.email,
    name: response.user.name,
    provider: response.provider,
    accessToken: response.accessToken,
    refreshToken: response.refreshToken,
    accessTokenExpiresAt: response.accessTokenExpiresAt,
    refreshTokenExpiresAt: response.refreshTokenExpiresAt,
  }
}

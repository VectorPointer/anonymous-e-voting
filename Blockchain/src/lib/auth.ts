export interface AuditSession {
  userId: string
  email: string
  name: string | null
  accessToken: string
  refreshToken: string
  accessTokenExpiresAt: string
  refreshTokenExpiresAt: string
}

interface AuthResponse {
  accessToken: string
  refreshToken: string
  accessTokenExpiresAt: string
  refreshTokenExpiresAt: string
  user: {
    id: string
    email: string
    name: string | null
  }
}

interface UserProfile {
  id: string
  email: string
  name: string | null
}

const SESSION_KEY = 'isego_audit_session'

export class UnauthorizedError extends Error {
  constructor(message = 'Unauthorized') {
    super(message)
  }
}

export function getStoredSession(): AuditSession | null {
  if (typeof window === 'undefined') {
    return null
  }

  const raw = window.sessionStorage.getItem(SESSION_KEY)
  if (!raw) {
    return null
  }

  try {
    const session = JSON.parse(raw) as AuditSession
    if (!session.accessToken || !session.refreshToken || !session.userId) {
      clearStoredSession()
      return null
    }
    return session
  } catch {
    clearStoredSession()
    return null
  }
}

export async function login(email: string, password: string): Promise<AuditSession> {
  if (!email || !password) {
    throw new Error('Email and password are required.')
  }

  const response = await requestJson<AuthResponse>('/api/auth/login', {
    method: 'POST',
    body: { email, password },
  })

  const session = toSession(response)
  saveSession(session)
  return session
}

export async function refreshSession(): Promise<AuditSession | null> {
  const current = getStoredSession()
  if (!current?.refreshToken) {
    clearStoredSession()
    return null
  }

  if (isRefreshTokenExpired(current)) {
    clearStoredSession()
    return null
  }

  try {
    const response = await requestJson<AuthResponse>('/api/auth/refresh', {
      method: 'POST',
      body: { refreshToken: current.refreshToken },
    })

    const session = toSession(response)
    saveSession(session)
    return session
  } catch (error) {
    clearStoredSession()
    if (error instanceof UnauthorizedError) {
      return null
    }
    throw error
  }
}

export async function initializeSession(): Promise<AuditSession | null> {
  const current = getStoredSession()
  if (!current) {
    clearStoredSession()
    return null
  }

  if (!isAccessTokenExpired(current)) {
    try {
      const profile = await requestJson<UserProfile>('/api/auth/me', {
        accessToken: current.accessToken,
      })

      const session: AuditSession = {
        ...current,
        userId: profile.id,
        email: profile.email,
        name: profile.name,
      }

      saveSession(session)
      return session
    } catch (error) {
      if (!(error instanceof UnauthorizedError)) {
        return current
      }
    }
  }

  return refreshSession()
}

export async function logout(session: AuditSession | null): Promise<void> {
  try {
    if (session) {
      await requestJson('/api/auth/logout', {
        method: 'POST',
        accessToken: session.accessToken,
      })
    }
  } catch {
    // Best effort only.
  } finally {
    clearStoredSession()
  }
}

function saveSession(session: AuditSession): void {
  if (typeof window === 'undefined') {
    return
  }

  window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(session))
}

function clearStoredSession(): void {
  if (typeof window === 'undefined') {
    return
  }

  window.sessionStorage.removeItem(SESSION_KEY)
}

function isAccessTokenExpired(session: AuditSession): boolean {
  if (!session.accessTokenExpiresAt) {
    return true
  }

  return new Date(session.accessTokenExpiresAt).getTime() - 30_000 < Date.now()
}

function isRefreshTokenExpired(session: AuditSession): boolean {
  if (!session.refreshTokenExpiresAt) {
    return true
  }

  return new Date(session.refreshTokenExpiresAt).getTime() < Date.now()
}

function toSession(response: AuthResponse): AuditSession {
  return {
    userId: response.user.id,
    email: response.user.email,
    name: response.user.name,
    accessToken: response.accessToken,
    refreshToken: response.refreshToken,
    accessTokenExpiresAt: response.accessTokenExpiresAt,
    refreshTokenExpiresAt: response.refreshTokenExpiresAt,
  }
}

async function requestJson<T>(
  path: string,
  init: {
    method?: 'GET' | 'POST'
    body?: unknown
    accessToken?: string
  } = {},
): Promise<T> {
  const headers: Record<string, string> = {}

  if (init.body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }

  if (init.accessToken) {
    headers.Authorization = `Bearer ${init.accessToken}`
  }

  const response = await fetch(path, {
    method: init.method ?? 'GET',
    headers,
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    credentials: 'same-origin',
  })

  if (response.status === 401 || response.status === 403) {
    throw new UnauthorizedError('Your session is no longer valid.')
  }

  if (!response.ok) {
    throw new Error(await readErrorMessage(response))
  }

  if (response.status === 204) {
    return undefined as T
  }

  const contentType = response.headers.get('content-type')
  if (!contentType?.includes('application/json')) {
    throw new Error('Unexpected response format from the backend.')
  }

  return await response.json() as T
}

async function readErrorMessage(response: Response): Promise<string> {
  try {
    const body = await response.json() as {
      error?: string
      message?: string
      details?: Array<{ field?: string; message?: string }>
    }

    if (Array.isArray(body.details) && body.details.length > 0) {
      return body.details
        .map((detail) => detail.field ? `${detail.field}: ${detail.message ?? 'Invalid value'}` : (detail.message ?? 'Invalid value'))
        .join(' · ')
    }

    return body.error ?? body.message ?? `Request failed (${response.status}).`
  } catch {
    return `Request failed (${response.status}).`
  }
}

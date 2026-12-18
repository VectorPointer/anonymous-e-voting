import type { Result } from '../lib/result'

// ──────────────────────────────────────────────────────────
// Types
// ──────────────────────────────────────────────────────────

export interface ApiError {
  status: number
  message: string
  code?: string
}

// ──────────────────────────────────────────────────────────
// Token storage (sessionStorage — cleared on tab close)
// ──────────────────────────────────────────────────────────

const TOKEN_KEY = 'isego_access_token'

export function getStoredToken(): string | null {
  return sessionStorage.getItem(TOKEN_KEY)
}

export function setStoredToken(token: string): void {
  sessionStorage.setItem(TOKEN_KEY, token)
}

export function clearStoredToken(): void {
  sessionStorage.removeItem(TOKEN_KEY)
}

function getBackendBaseUrl(): string | null {
  return import.meta.env.VITE_BACKEND_URL || null
}

function isAbsoluteUrl(value: string): boolean {
  return /^https?:\/\//.test(value)
}

export function resolveBackendUrl(path: string): string {
  if (isAbsoluteUrl(path)) {
    return path
  }

  const baseUrl = getBackendBaseUrl()
  if (!baseUrl) {
    return path
  }

  return new URL(path, baseUrl).toString()
}

// ──────────────────────────────────────────────────────────
// HTTP client
// ──────────────────────────────────────────────────────────

const TIMEOUT_MS = 30_000

/**
 * Optional callback invoked on 401 for ISEGO-authenticated requests.
 * Set by the session store to trigger token refresh + retry.
 * Returns the new access token on success, null on failure.
 */
let onUnauthorized: (() => Promise<string | null>) | null = null

export function setOnUnauthorized(handler: (() => Promise<string | null>) | null): void
{
  onUnauthorized = handler
}

interface RequestConfig<T> {
  path: string
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  body?: unknown
  auth?: boolean
  // NOTA: When rawBody is set, body is sent as-is (no JSON.stringify).
  // Used for FormData uploads (multipart/form-data).
  rawBody?: BodyInit
  // NOTA: Additional headers merged into the request.
  // Used for service-specific headers and future extensibility.
  headers?: Record<string, string>
  // Runtime parser for defensive response validation.
  parse?: (value: unknown) => T
}

export async function httpRequest<T>(config: RequestConfig<T>): Promise<Result<T, ApiError>> {
  const result = await executeRequest<T>(config)

  // === 401 interceptor: attempt token refresh and retry once
  // Only for ISEGO-authenticated requests without a custom Authorization header.
  if (
    !result.ok
    && result.error.status === 401
    && config.auth !== false
    && !config.headers?.Authorization
    && onUnauthorized
  )
  {
    const newToken = await onUnauthorized()
    if (newToken)
    {
      // Retry with the new token
      return executeRequest<T>(config)
    }
  }

  return result
}

async function executeRequest<T>(config: RequestConfig<T>): Promise<Result<T, ApiError>> {
  const { path, method = 'GET', body, auth = true, rawBody, headers: customHeaders, parse } = config
  const url = resolveBackendUrl(path)

  const headers: Record<string, string> = {}

  // NOTA: When using rawBody (FormData), do NOT set Content-Type.
  // The browser sets it automatically with the correct boundary.
  if (body !== undefined && !rawBody) {
    headers['Content-Type'] = 'application/json'
  }

  if (auth) {
    const token = getStoredToken()
    if (token) {
      headers['Authorization'] = `Bearer ${token}`
    }
  }

  // Merge custom headers after defaults
  if (customHeaders) {
    Object.assign(headers, customHeaders)
  }

  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), TIMEOUT_MS)

  // 1.1. Determine the fetch body: rawBody (FormData) takes priority over JSON body
  const fetchBody = rawBody ?? (body !== undefined ? JSON.stringify(body) : undefined)

  try {
    const response = await fetch(url, {
      method,
      headers,
      body: fetchBody,
      signal: controller.signal,
      credentials: 'same-origin',
    }).finally(() => clearTimeout(timeoutId))

    if (response.ok) {
      // Handle 204 No Content
      if (response.status === 204) {
        return { ok: true, value: undefined as T }
      }

      const contentType = response.headers.get('content-type')
      if (!contentType?.includes('application/json')) {
        return { ok: false, error: { status: response.status, message: 'Unexpected response format', code: 'INVALID_RESPONSE' } }
      }

      let data: T
      try {
        const raw = await response.json()
        data = (parse ? parse(raw) : raw) as T
      } catch {
        return { ok: false, error: { status: response.status, message: 'Failed to validate response', code: 'INVALID_RESPONSE' } }
      }

      return { ok: true, value: data }
    }

    // Parse error body
    let errorBody: {
      error?: string
      message?: string
      code?: string
      details?: Array<{ field?: string; message?: string }>
    } = {}
    try {
      errorBody = await response.json()
    } catch {
      // non-JSON error response
    }

    const detailMessage = Array.isArray(errorBody.details) && errorBody.details.length > 0
      ? errorBody.details
        .map((detail) =>
          detail.field
            ? `${detail.field}: ${detail.message ?? 'Invalid value'}`
            : (detail.message ?? 'Invalid value'))
        .join(' · ')
      : undefined

    return {
      ok: false,
      error: {
        status: response.status,
        message: detailMessage ?? errorBody.error ?? errorBody.message ?? `Request failed (${response.status})`,
        code: errorBody.code,
      },
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { ok: false, error: { status: 0, message: 'Request timed out', code: 'TIMEOUT' } }
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return { ok: false, error: { status: 0, message: 'No internet connection', code: 'OFFLINE' } }
    }
    return { ok: false, error: { status: 0, message: 'Network error', code: 'NETWORK_ERROR' } }
  }
}

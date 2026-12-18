/**
 * CA module client — all requests to the Certificate Authority service.
 *
 * The CA is a separate service from the platform backend. It handles:
 *   - Voter authentication (census-based, no ISEGO account required)
 *   - Commitment registration (Merkle leaf insertion)
 *   - Frozen census publication for local path derivation by the voter client
 *
 * Uses VITE_CA_URL as the base URL. If not configured, requests will
 * fail with a clear error indicating the CA module is not available.
 */

import { CA_ENDPOINTS } from './endpoints'
import {
  parseRegistrationAccessResponse,
  parseRegisterCommitmentResponse,
} from './parsers'
import type { Result } from '../lib/result'
import type { ApiError } from './httpClient'
import type {
  RegistrationAccessResponse,
  RegisterCommitmentResponse,
} from '../types'

// ──────────────────────────────────────────────────────────
// CA base URL
// ──────────────────────────────────────────────────────────

function getCABaseUrl(): string | null {
  return import.meta.env.VITE_CA_URL || null
}

// ──────────────────────────────────────────────────────────
// CA HTTP primitives
// ──────────────────────────────────────────────────────────

const TIMEOUT_MS = 30_000

interface CARequestConfig<T> {
  path: string
  method?: 'GET' | 'POST'
  body?: unknown
  /** Runtime parser for defensive response validation. */
  parse?: (value: unknown) => T
}

interface RegisterCommitmentInput {
  portalElectionId: string
  commitment: string | { toHex(): string }
  registrationToken: string
}

/**
 * Execute an HTTP request against the CA module.
 * Never sends ISEGO platform tokens — the CA has its own auth model.
 */
async function caRequest<T>(config: CARequestConfig<T>): Promise<Result<T, ApiError>> {
  const baseUrl = getCABaseUrl()
  if (!baseUrl) {
    return {
      ok: false,
      error: {
        status: 0,
        message: 'El modulo CA no esta configurado. Establece VITE_CA_URL en el entorno.',
        code: 'CA_NOT_CONFIGURED',
      },
    }
  }

  const { path, method = 'GET', body, parse } = config
  const url = `${baseUrl}${path}`

  const headers: Record<string, string> = {}

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }

  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), TIMEOUT_MS)

  try {
    const response = await fetch(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    }).finally(() => clearTimeout(timeoutId))

    if (response.ok) {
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
    let errorBody: { error?: string; message?: string; code?: string } = {}
    try {
      errorBody = await response.json()
    } catch {
      // non-JSON error response
    }

    return {
      ok: false,
      error: {
        status: response.status,
        message: errorBody.error ?? errorBody.message ?? `CA request failed (${response.status})`,
        code: errorBody.code,
      },
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { ok: false, error: { status: 0, message: 'CA request timed out', code: 'TIMEOUT' } }
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return { ok: false, error: { status: 0, message: 'No internet connection', code: 'OFFLINE' } }
    }
    return {
      ok: false,
      error: {
        status: 0,
        message: 'No se pudo conectar con el modulo CA. Verifica que el servicio este activo.',
        code: 'CA_UNREACHABLE',
      },
    }
  }
}

/**
 * Validate election-specific credentials before generating the local secret.
 * On success, the CA returns a short-lived registration token.
 */
export function requestRegistrationAccess(
  portalElectionId: string,
  user: string,
  code: string,
): Promise<Result<RegistrationAccessResponse, ApiError>> {
  return caRequest<RegistrationAccessResponse>({
    path: CA_ENDPOINTS.registrationAccess(portalElectionId),
    method: 'POST',
    body: { user, code },
    parse: parseRegistrationAccessResponse,
  })
}

// ──────────────────────────────────────────────────────────
// Commitment registration
// ──────────────────────────────────────────────────────────

/**
 * Register a commitment (Merkle leaf) using a short-lived registration token
 * previously issued by the CA for this election.
 */
export function registerCommitment(
  {
    portalElectionId,
    commitment,
    registrationToken,
  }: RegisterCommitmentInput,
): Promise<Result<RegisterCommitmentResponse, ApiError>> {
  return caRequest<RegisterCommitmentResponse>({
    path: CA_ENDPOINTS.registerCommitment(portalElectionId),
    method: 'POST',
    body: {
      commitment: typeof commitment === 'string' ? commitment : commitment.toHex(),
      registrationToken,
    },
    parse: parseRegisterCommitmentResponse,
  })
}

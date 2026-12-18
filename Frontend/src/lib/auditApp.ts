const LOCAL_AUDIT_APP_URL = 'http://localhost:5174'

export function getAuditAppUrl(electionId?: string): string | null {
  const baseUrl = resolveAuditAppBaseUrl()
  if (!baseUrl) {
    return null
  }

  const url = new URL(baseUrl, typeof window !== 'undefined' ? window.location.origin : LOCAL_AUDIT_APP_URL)
  if (electionId) {
    url.searchParams.set('electionId', electionId)
  }

  return url.toString()
}

function resolveAuditAppBaseUrl(): string | null {
  const configured = sanitizeUrl(import.meta.env.VITE_AUDIT_APP_URL)
  if (configured) {
    return configured
  }

  if (typeof window !== 'undefined' && isLocalHostname(window.location.hostname)) {
    return LOCAL_AUDIT_APP_URL
  }

  return null
}

function sanitizeUrl(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null
  }

  const trimmed = value.trim()
  if (!trimmed) {
    return null
  }

  return trimmed.endsWith('/') ? trimmed.slice(0, -1) : trimmed
}

function isLocalHostname(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1'
}

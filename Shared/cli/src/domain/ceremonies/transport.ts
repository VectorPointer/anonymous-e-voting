import { ValidationError } from '../../core/errors.ts'
import type { PtiMode } from '../../core/mode.ts'

const LOCAL_MODES: readonly PtiMode[] = ['development-local', 'ci']

function isLocalMode(mode: PtiMode): boolean {
  return LOCAL_MODES.includes(mode)
}

export function isLoopbackHost(host: string): boolean {
  const h = host.trim().toLowerCase().replace(/^\[(.*)]$/, '$1')
  return h === 'localhost'
    || h.endsWith('.localhost')
    || h === '::1'
    || /^127(?:\.\d{1,3}){3}$/.test(h)
}

function parseHttpUrl(label: string, raw: string): URL {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new ValidationError(`${label} must be an http(s):// URL (got: ${raw})`)
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new ValidationError(`${label} must be an http(s):// URL (got: ${raw})`)
  }
  return url
}

function requireLoopbackUrlIfPlainHttp(label: string, raw: string): void {
  const url = parseHttpUrl(label, raw)
  if (url.protocol === 'http:' && !isLoopbackHost(url.hostname)) {
    throw new ValidationError(
      `${label} may use http:// only for localhost/loopback in development-local (got: ${raw})`,
    )
  }
}

function requireHttpsUrl(label: string, raw: string): void {
  const url = parseHttpUrl(label, raw)
  if (url.protocol !== 'https:') {
    throw new ValidationError(`${label} must use https:// outside localhost development (got: ${raw})`)
  }
}

function requireLoopbackHost(label: string, host: string): void {
  if (host && !isLoopbackHost(host)) {
    throw new ValidationError(
      `${label} must be localhost/loopback in development-local (got: ${host})`,
    )
  }
}

export function resolveCeremonyTransportPolicy(input: {
  readonly mode: PtiMode
  readonly backendBaseUrl: string
  readonly routerAdminUrl: string
  readonly routerPublicHost: string
  readonly relayPublicHost: string
  readonly insecureRequested: boolean
}): { insecureLocalhost: boolean } {
  if (input.insecureRequested && !isLocalMode(input.mode)) {
    throw new ValidationError('CEREMONIES_INSECURE must not be set outside localhost development')
  }

  if (!isLocalMode(input.mode)) {
    requireHttpsUrl('BACKEND_BASE_URL', input.backendBaseUrl)
    return { insecureLocalhost: false }
  }

  requireLoopbackUrlIfPlainHttp('BACKEND_BASE_URL', input.backendBaseUrl)
  requireLoopbackUrlIfPlainHttp('ROUTER_ADMIN_URL', input.routerAdminUrl)
  requireLoopbackHost('ROUTER_PUBLIC_HOST', input.routerPublicHost)
  requireLoopbackHost('RELAY_PUBLIC_HOST', input.relayPublicHost)

  return { insecureLocalhost: true }
}

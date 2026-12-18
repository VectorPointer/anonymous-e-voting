import type { CryptoCoreArtifactsConfig } from '../types'

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])

export function resolvePublicArtifactUrl(url: string): string {
  if (typeof window === 'undefined') return url

  try {
    const parsed = new URL(url, window.location.origin)
    if (LOOPBACK_HOSTS.has(parsed.hostname) && !LOOPBACK_HOSTS.has(window.location.hostname)) {
      return `${window.location.origin}${parsed.pathname}${parsed.search}${parsed.hash}`
    }
    return url
  } catch {
    return url
  }
}

export function resolveCryptoCoreArtifacts<T extends CryptoCoreArtifactsConfig>(artifacts: T): T {
  return {
    ...artifacts,
    jsUrl: artifacts.jsUrl ? resolvePublicArtifactUrl(artifacts.jsUrl) : artifacts.jsUrl,
    wasmUrl: artifacts.wasmUrl ? resolvePublicArtifactUrl(artifacts.wasmUrl) : artifacts.wasmUrl,
  } as T
}

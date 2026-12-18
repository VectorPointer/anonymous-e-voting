import { env } from '../../config/env.js'

export interface RelayerReadiness {
  ready: boolean
  reason: string | null
}

const FETCH_TIMEOUT_MS = 10_000

export async function checkRelayerReadiness(portalElectionId: string): Promise<RelayerReadiness> {
  const url = new URL(`/api/elections/${encodeURIComponent(portalElectionId)}/ready`, env.RELAYER_BASE_URL)

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
  let response: Response
  try {
    response = await fetch(url.toString(), { signal: controller.signal })
  } catch (error) {
    return {
      ready: false,
      reason: `Relayer unreachable at ${env.RELAYER_BASE_URL}: ${error instanceof Error ? error.message : String(error)}`,
    }
  } finally {
    clearTimeout(timer)
  }

  if (!response.ok) {
    return { ready: false, reason: `Relayer returned HTTP ${response.status}` }
  }

  const body = (await response.json()) as { ready?: unknown; reason?: unknown }
  if (body.ready === true) {
    return { ready: true, reason: null }
  }
  return {
    ready: false,
    reason: typeof body.reason === 'string' && body.reason.trim().length > 0
      ? body.reason
      : 'Relayer reported the election is not ready.',
  }
}

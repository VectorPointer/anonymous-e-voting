import { env } from '../../config/env.js'

/**
 * Aggregates live counters from the Relayer (on-chain votes) and the CA
 * (registered commitments). DB-backed counters in the elections table
 * become a fallback for when either service is temporarily unavailable,
 * so the API never blocks on a single upstream.
 *
 * Kept transport-only on purpose: callers supply the identifiers and
 * decide how to merge with persisted values.
 */
export interface LiveCounters {
  votesCount: number | null
  registeredVotersCount: number | null
}

const FETCH_TIMEOUT_MS = 3000

async function fetchWithTimeout(url: string, init?: RequestInit): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

async function fetchVoteCount(portalElectionId: string): Promise<number | null> {
  try {
    const url = new URL(`/api/elections/${encodeURIComponent(portalElectionId)}/stats`, env.RELAYER_BASE_URL)
    const response = await fetchWithTimeout(url.toString())
    if (!response.ok) {
      return null
    }
    const body = (await response.json()) as { voteCount?: unknown }
    return typeof body.voteCount === 'number' && Number.isFinite(body.voteCount) ? body.voteCount : null
  } catch {
    return null
  }
}

async function fetchCommitmentCount(portalElectionId: string, caAccessToken: string): Promise<number | null> {
  try {
    const url = new URL(
      `/api/admin/elections/${encodeURIComponent(portalElectionId)}/commitment-stats`,
      env.CA_BASE_URL,
    )
    const response = await fetchWithTimeout(url.toString(), {
      headers: { Authorization: `Bearer ${caAccessToken}` },
    })
    if (!response.ok) {
      return null
    }
    const body = (await response.json()) as { commitmentCount?: unknown }
    return typeof body.commitmentCount === 'number' && Number.isFinite(body.commitmentCount)
      ? body.commitmentCount
      : null
  } catch {
    return null
  }
}

export async function fetchLiveCounters(params: {
  portalElectionId: string
  caAccessToken: string | null
}): Promise<LiveCounters> {
  const [votesCount, registeredVotersCount] = await Promise.all([
    fetchVoteCount(params.portalElectionId),
    params.caAccessToken ? fetchCommitmentCount(params.portalElectionId, params.caAccessToken) : Promise.resolve(null),
  ])
  return { votesCount, registeredVotersCount }
}

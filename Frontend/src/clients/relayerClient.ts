import type { Result } from '../lib/result'
import { resolvePublicArtifactUrl } from '../lib/publicArtifactUrls'
import type { ApiError } from './httpClient'
import type {
  RelayerVoteAcceptance,
  RelayerVoteStatusResponse,
  VoteReceipt,
  VoteSubmissionPayload,
} from '../types'

const TIMEOUT_MS = 30_000

function parseRelayerVoteAcceptance(value: unknown): RelayerVoteAcceptance {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Relayer response must be an object')
  }

  const record = value as Record<string, unknown>
  const receiptId = record.receiptId
  const txHash = record.txHash
  const acceptedAt = record.acceptedAt
  const portalElectionId = record.portalElectionId
  const nullifier = record.nullifier

  if (typeof receiptId !== 'string' || receiptId.length === 0) {
    throw new Error('Relayer response.receiptId must be a non-empty string')
  }
  if (txHash !== null && typeof txHash !== 'string') {
    throw new Error('Relayer response.txHash must be a string or null')
  }
  if (typeof acceptedAt !== 'string' || Number.isNaN(Date.parse(acceptedAt))) {
    throw new Error('Relayer response.acceptedAt must be an ISO-8601 timestamp')
  }
  if (typeof portalElectionId !== 'string') {
    throw new Error('Relayer response.portalElectionId must be a string')
  }
  if (typeof nullifier !== 'string') {
    throw new Error('Relayer response.nullifier must be a string')
  }

  const acceptance: RelayerVoteAcceptance = {
    receiptId,
    txHash: typeof txHash === 'string' ? txHash : null,
    acceptedAt,
    portalElectionId,
    nullifier,
    signature: { algorithm: 'HMAC-SHA256', value: '' },
  }

  const signature = record.signature
  if (typeof signature !== 'object' || signature === null || Array.isArray(signature)) {
    throw new Error('Relayer response.signature must be an object')
  }
  const sigRecord = signature as Record<string, unknown>
  if (sigRecord.algorithm !== 'HMAC-SHA256' || typeof sigRecord.value !== 'string') {
    throw new Error('Relayer response.signature has an unsupported shape')
  }
  acceptance.signature = { algorithm: 'HMAC-SHA256', value: sigRecord.value }

  return acceptance
}

function parseRelayerVoteStatusResponse(value: unknown): RelayerVoteStatusResponse {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Relayer vote-status response must be an object')
  }

  const record = value as Record<string, unknown>
  if (record.status !== 'pending' && record.status !== 'confirmed' && record.status !== 'reverted') {
    throw new Error('Relayer vote-status response.status is invalid')
  }

  return {
    ...parseRelayerVoteAcceptance(value),
    status: record.status,
    blockNumber: typeof record.blockNumber === 'number' && Number.isFinite(record.blockNumber)
      ? record.blockNumber
      : null,
    error: typeof record.error === 'string' ? record.error : null,
  }
}

function parseApiErrorBody(value: unknown, fallbackStatus: number): ApiError {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { status: fallbackStatus, message: `Relayer request failed (${fallbackStatus})` }
  }

  const record = value as Record<string, unknown>
  return {
    status: fallbackStatus,
    message: typeof record.error === 'string'
      ? record.error
      : typeof record.message === 'string'
        ? record.message
        : `Relayer request failed (${fallbackStatus})`,
    code: typeof record.code === 'string' ? record.code : undefined,
  }
}

async function fetchRelayerJson<T>(
  url: string,
  init: RequestInit,
  parse: (value: unknown) => T,
): Promise<Result<T, ApiError>> {
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), TIMEOUT_MS)

  try {
    const response = await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(init.headers ?? {}),
      },
    }).finally(() => clearTimeout(timeoutId))

    if (!response.ok) {
      let errorBody: unknown = null
      try {
        errorBody = await response.json()
      } catch {
        // Ignore non-JSON errors.
      }

      return { ok: false, error: parseApiErrorBody(errorBody, response.status) }
    }

    const raw = await response.json()
    return { ok: true, value: parse(raw) }
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      return { ok: false, error: { status: 0, message: 'Relayer request timed out', code: 'TIMEOUT' } }
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return { ok: false, error: { status: 0, message: 'No internet connection', code: 'OFFLINE' } }
    }

    return { ok: false, error: { status: 0, message: 'Unable to reach the relayer', code: 'RELAYER_UNREACHABLE' } }
  }
}

function buildRelayerVoteUrl(relayerUrl: string): string {
  return new URL('/api/votes', resolvePublicArtifactUrl(relayerUrl)).toString()
}

function buildRelayerVoteStatusUrl(relayerUrl: string): string {
  return new URL('/api/vote-status', resolvePublicArtifactUrl(relayerUrl)).toString()
}

export async function submitVote(
  relayerUrl: string,
  payload: VoteSubmissionPayload,
): Promise<Result<RelayerVoteAcceptance, ApiError>> {
  return fetchRelayerJson(buildRelayerVoteUrl(relayerUrl), {
    method: 'POST',
    body: JSON.stringify(payload),
  }, parseRelayerVoteAcceptance)
}

export async function getVoteStatus(
  relayerUrl: string,
  receipt: VoteReceipt,
): Promise<Result<RelayerVoteStatusResponse, ApiError>> {
  return fetchRelayerJson(buildRelayerVoteStatusUrl(relayerUrl), {
    method: 'POST',
    body: JSON.stringify({
      receiptId: receipt.receiptId,
      txHash: receipt.txHash,
      acceptedAt: receipt.acceptedAt,
      portalElectionId: receipt.portalElectionId,
      nullifier: receipt.nullifier,
      signature: receipt.signature,
    }),
  }, parseRelayerVoteStatusResponse)
}

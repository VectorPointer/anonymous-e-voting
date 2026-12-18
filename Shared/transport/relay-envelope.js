import * as crypto from 'node:crypto'

/**
 * Shared wire-level relay envelope used by every ceremony hosted on the
 * TrusteeRouter (DKG and Threshold Tally), plus the embedded DKG relay
 * inside the Trustees package.
 *
 * The relay does not inspect the payload — each ceremony validates its
 * own payload shape. The envelope only carries the routing metadata the
 * transport needs.
 *
 * Wire shape:
 *   {
 *     sessionId:   string                  // ceremony identifier
 *     round:       number                  // protocol round (-1 reserved for ABORT)
 *     messageId:   string                  // unique within a session (uuid v4)
 *     senderId:    string                  // trustee id, or 'router' for server messages
 *     recipientId: string | null           // null = broadcast
 *     kind:        string                  // ceremony-specific envelope kind
 *     payload:     object
 *     signature:   null                    // reserved; IP-based auth today
 *     timestamp:   string                  // ISO 8601
 *   }
 */

export const ROUTER_SENDER_ID = 'router'

export class RelayEnvelopeError extends Error {
  constructor(message) {
    super(message)
    this.name = 'RelayEnvelopeError'
  }
}

export function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Parses a JSON-encoded relay envelope and returns the validated value.
 * Throws `RelayEnvelopeError` on any structural issue. Callers are
 * expected to translate that error into their own protocol-violation
 * type if they need richer status codes.
 */
export function parseRelayEnvelope(rawJson) {
  let parsed
  try {
    parsed = typeof rawJson === 'string' ? JSON.parse(rawJson) : rawJson
  } catch (error) {
    throw new RelayEnvelopeError(`invalid JSON envelope: ${error instanceof Error ? error.message : String(error)}`)
  }

  if (!isRecord(parsed)) {
    throw new RelayEnvelopeError('envelope must be a JSON object')
  }
  if (typeof parsed.sessionId !== 'string' || parsed.sessionId.length === 0) {
    throw new RelayEnvelopeError('sessionId is required')
  }
  if (typeof parsed.round !== 'number' || !Number.isFinite(parsed.round)) {
    throw new RelayEnvelopeError('round must be a finite number')
  }
  if (typeof parsed.messageId !== 'string' || parsed.messageId.length === 0) {
    throw new RelayEnvelopeError('messageId is required')
  }
  if (typeof parsed.senderId !== 'string' || parsed.senderId.length === 0) {
    throw new RelayEnvelopeError('senderId is required')
  }
  if (parsed.recipientId !== null && parsed.recipientId !== undefined
      && typeof parsed.recipientId !== 'string') {
    throw new RelayEnvelopeError('recipientId must be a string or null')
  }
  if (typeof parsed.kind !== 'string' || parsed.kind.length === 0) {
    throw new RelayEnvelopeError('kind is required')
  }
  if (!isRecord(parsed.payload)) {
    throw new RelayEnvelopeError('payload must be an object')
  }
  if (parsed.signature !== null && parsed.signature !== undefined) {
    throw new RelayEnvelopeError('signature must be null while IP-based auth is in use')
  }
  if (typeof parsed.timestamp !== 'string' || parsed.timestamp.length === 0) {
    throw new RelayEnvelopeError('timestamp is required')
  }

  return {
    sessionId: parsed.sessionId,
    round: parsed.round,
    messageId: parsed.messageId,
    senderId: parsed.senderId,
    recipientId: parsed.recipientId ?? null,
    kind: parsed.kind,
    payload: parsed.payload,
    signature: null,
    timestamp: parsed.timestamp,
  }
}

/**
 * Builds an envelope sent by the relay/router itself.
 */
export function buildServerEnvelope({
  sessionId,
  kind,
  round,
  payload,
  recipientId = null,
  senderId = ROUTER_SENDER_ID,
}) {
  return {
    sessionId,
    round,
    messageId: crypto.randomUUID(),
    senderId,
    recipientId,
    kind,
    payload,
    signature: null,
    timestamp: new Date().toISOString(),
  }
}

/**
 * Builds an envelope sent by a trustee. Convenience wrapper that fills
 * in `messageId`, `timestamp`, and `signature: null`.
 */
export function buildClientEnvelope({
  sessionId,
  kind,
  round,
  senderId,
  payload,
  recipientId = null,
}) {
  return {
    sessionId,
    round,
    messageId: crypto.randomUUID(),
    senderId,
    recipientId,
    kind,
    payload,
    signature: null,
    timestamp: new Date().toISOString(),
  }
}

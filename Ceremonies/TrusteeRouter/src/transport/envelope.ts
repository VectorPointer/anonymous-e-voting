import {
  buildServerEnvelope,
  isRecord,
  parseRelayEnvelope,
  RelayEnvelopeError,
  type RelayEnvelope,
} from '../../../../Shared/transport/relay-envelope.js'
import { ProtocolViolationError } from '../domain/errors.js'

export type RouterEnvelope = RelayEnvelope

export { isRecord }

/**
 * Validates an inbound JSON message and turns Shared validation errors
 * into router-typed `ProtocolViolationError` so HTTP/WS responders can
 * translate them into stable status codes.
 */
export function parseEnvelope(raw: string): RouterEnvelope {
  try {
    return parseRelayEnvelope(raw)
  } catch (error) {
    if (error instanceof RelayEnvelopeError) {
      throw new ProtocolViolationError(error.message)
    }
    throw error
  }
}

/**
 * Helper for building envelopes sent by the router.
 */
export function createServerEnvelope(
  sessionId: string,
  kind: string,
  round: number,
  payload: Record<string, unknown>,
  recipientId: string | null = null,
): RouterEnvelope {
  return buildServerEnvelope({ sessionId, kind, round, payload, recipientId })
}

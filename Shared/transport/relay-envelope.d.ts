export declare const ROUTER_SENDER_ID: 'router'

export declare class RelayEnvelopeError extends Error {
  constructor(message: string)
}

export interface RelayEnvelope<K extends string = string> {
  sessionId: string
  round: number
  messageId: string
  senderId: string
  recipientId: string | null
  kind: K
  payload: Record<string, unknown>
  signature: null
  timestamp: string
}

export declare function isRecord(value: unknown): value is Record<string, unknown>

export declare function parseRelayEnvelope<K extends string = string>(
  rawJson: string | unknown,
): RelayEnvelope<K>

export declare function buildServerEnvelope<K extends string = string>(input: {
  sessionId: string
  kind: K
  round: number
  payload: Record<string, unknown>
  recipientId?: string | null
  senderId?: string
}): RelayEnvelope<K>

export declare function buildClientEnvelope<K extends string = string>(input: {
  sessionId: string
  kind: K
  round: number
  senderId: string
  payload: Record<string, unknown>
  recipientId?: string | null
}): RelayEnvelope<K>

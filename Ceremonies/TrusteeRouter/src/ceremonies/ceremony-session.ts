import type { WebSocket } from 'ws'
import type { RouterEnvelope } from '../transport/envelope.js'

/**
 * Any ceremony (DKG, Tally, …) exposes the same tiny transport-facing
 * contract. The WsSessionRouter calls these hooks; the ceremony owns
 * its internal state machine and cryptographic checks.
 *
 * Implementations MUST be resilient to disconnections — the router
 * will call `onDisconnect` and may call `onJoin` again with the same
 * trusteeId if the peer reconnects.
 */
export interface CeremonySession {
  readonly sessionId: string
  readonly kind: 'dkg' | 'tally'

  /** Validates the JOIN envelope, binds `senderId` to `ws`, and returns the trusteeId on success. */
  onJoin(
    envelope: RouterEnvelope,
    context: SessionJoinContext,
  ): Promise<string> | string

  /** Called for every non-JOIN envelope coming from an already-joined trustee. */
  onMessage(envelope: RouterEnvelope): Promise<void> | void

  /** Called when a previously-joined trustee disconnects (any reason). */
  onDisconnect(trusteeId: string): void

  /** Public snapshot suitable for HTTP status endpoints. */
  snapshot(): unknown

  /** True when the ceremony can no longer make progress (complete or aborted). */
  isTerminal(): boolean
}

export interface SessionJoinContext {
  /** The WebSocket that sent the JOIN envelope. */
  readonly ws: WebSocket
  /** Normalised remote IP seen by the server. */
  readonly remoteIp: string
  /** Sends an envelope to a specific already-joined trustee. */
  sendTo(trusteeId: string, envelope: RouterEnvelope): boolean
  /** Broadcasts an envelope to every joined trustee. `excludeId` skips one peer. */
  broadcast(envelope: RouterEnvelope, excludeId?: string): void
}

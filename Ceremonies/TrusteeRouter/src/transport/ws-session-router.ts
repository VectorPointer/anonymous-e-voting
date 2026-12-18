import type { IncomingMessage } from 'node:http'
import { WebSocketServer, WebSocket } from 'ws'
import type { Logger } from '../domain/logger.js'
import { ProtocolViolationError, RouterError } from '../domain/errors.js'
import type { CeremonySession, SessionJoinContext } from '../ceremonies/ceremony-session.js'
import { parseEnvelope, type RouterEnvelope } from './envelope.js'

export interface WsSessionRouterOptions {
  /**
   * Closes a connection that has not produced a pong within
   * `2 * heartbeatMs`. 0 disables the heartbeat (not recommended in
   * production — NAT/firewall idle timeouts will silently strand
   * trustees).
   */
  readonly heartbeatMs: number
  /** Hard cap on a single inbound WS frame, in bytes. */
  readonly maxPayloadBytes: number
  /**
   * If non-null, only WebSocket upgrades whose `Origin` header is in
   * this list are accepted. `null` accepts any origin (the trustee
   * client never sets a browser-style Origin header anyway).
   */
  readonly allowedOrigins: string[] | null
  /**
   * Number of reverse-proxy hops to trust when reading
   * `X-Forwarded-For`. 0 = no proxy; the socket's peer IP is used
   * directly.
   */
  readonly trustProxyHops: number
}

const DEFAULT_OPTIONS: WsSessionRouterOptions = {
  heartbeatMs: 25_000,
  maxPayloadBytes: 1 * 1024 * 1024,
  allowedOrigins: null,
  trustProxyHops: 0,
}

/**
 * WebSocket multiplexer.
 *
 * Owns a single `WebSocketServer` and dispatches inbound envelopes to
 * the `CeremonySession` registered under each `sessionId`. It does not
 * understand any ceremony semantics — only routing, identity binding,
 * and replay protection.
 *
 * Invariants enforced here:
 *  - `sessionId` must match a registered ceremony.
 *  - Each socket may only JOIN once, and must JOIN before any other
 *    message is accepted.
 *  - `senderId` of every non-JOIN envelope must equal the trusteeId
 *    that was bound to the socket at JOIN.
 *  - `messageId` must be globally unique within a ceremony.
 *  - Idle connections are pinged every `heartbeatMs`; sockets that miss
 *    a pong window are terminated so a stale slot is freed.
 */
export class WsSessionRouter {
  private wss: WebSocketServer | null = null
  private readonly sessions = new Map<string, CeremonySession>()
  private readonly socketBindings = new WeakMap<WebSocket, { sessionId: string; trusteeId: string }>()
  private readonly connectionsBySession = new Map<string, Map<string, WebSocket>>()
  private readonly seenMessageIds = new Map<string, Set<string>>()
  private readonly liveSockets = new WeakSet<WebSocket>()
  private heartbeatTimer: NodeJS.Timeout | null = null
  private readonly options: WsSessionRouterOptions

  constructor(
    private readonly port: number,
    private readonly logger: Logger,
    options: Partial<WsSessionRouterOptions> = {},
  ) {
    this.options = { ...DEFAULT_OPTIONS, ...options }
  }

  register(session: CeremonySession): void {
    if (this.sessions.has(session.sessionId)) {
      throw new RouterError('CEREMONY_CONFLICT', `session ${session.sessionId} already registered`, 409)
    }
    this.sessions.set(session.sessionId, session)
    this.connectionsBySession.set(session.sessionId, new Map())
    this.seenMessageIds.set(session.sessionId, new Set())
    this.logger.info('session registered', { sessionId: session.sessionId, kind: session.kind })
  }

  unregister(sessionId: string): void {
    const session = this.sessions.get(sessionId)
    if (!session) return

    const connections = this.connectionsBySession.get(sessionId)
    if (connections) {
      for (const ws of connections.values()) {
        if (ws.readyState === WebSocket.OPEN) ws.close()
      }
    }
    this.connectionsBySession.delete(sessionId)
    this.seenMessageIds.delete(sessionId)
    this.sessions.delete(sessionId)
    this.logger.info('session unregistered', { sessionId })
  }

  getSession(sessionId: string): CeremonySession | undefined {
    return this.sessions.get(sessionId)
  }

  start(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.wss = new WebSocketServer({
        port: this.port,
        maxPayload: this.options.maxPayloadBytes,
        verifyClient: (info, done) => {
          if (this.options.allowedOrigins === null) {
            done(true)
            return
          }
          const origin = info.origin ?? info.req.headers.origin ?? ''
          if (origin === '' || this.options.allowedOrigins.includes(origin)) {
            done(true)
            return
          }
          this.logger.warn('rejected ws origin', { origin })
          done(false, 403, 'forbidden origin')
        },
      }, () => {
        this.logger.info('ws listening', { port: this.port })
        resolve()
      })

      this.wss.on('error', (error: NodeJS.ErrnoException) => {
        if (error.code === 'EADDRINUSE') {
          reject(new Error(
            `WebSocket port ${this.port} is already in use. ` +
            `Stop the previous process or run: ./dev.sh restart`,
          ))
          return
        }
        this.logger.error('ws server error', { error: error.message, code: error.code })
      })

      this.wss.on('connection', (ws, request) => this.onConnection(ws, request))

      if (this.options.heartbeatMs > 0) {
        this.heartbeatTimer = setInterval(() => this.runHeartbeat(), this.options.heartbeatMs)
        // Allow the process to exit even with the heartbeat scheduled.
        this.heartbeatTimer.unref?.()
      }
    })
  }

  async stop(): Promise<void> {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer)
      this.heartbeatTimer = null
    }
    if (!this.wss) return
    for (const ws of this.wss.clients) ws.close()
    await new Promise<void>((resolve) => this.wss!.close(() => resolve()))
    this.wss = null
  }

  // ── Internal ──────────────────────────────────────────────────────────────

  private onConnection(ws: WebSocket, request: IncomingMessage): void {
    const remoteIp = this.resolveClientIp(request)

    this.liveSockets.add(ws)
    ws.on('pong', () => { this.liveSockets.add(ws) })

    ws.on('message', (data) => {
      void this.onMessage(ws, remoteIp, data.toString()).catch((error) => {
        this.sendError(ws, error)
      })
    })

    ws.on('close', () => this.onClose(ws))
    ws.on('error', (error) => {
      this.logger.warn('ws error', { error: error.message })
    })
  }

  private async onMessage(ws: WebSocket, remoteIp: string, raw: string): Promise<void> {
    let envelope: RouterEnvelope
    try {
      envelope = parseEnvelope(raw)
    } catch (error) {
      this.sendError(ws, error as Error)
      return
    }

    const session = this.sessions.get(envelope.sessionId)
    if (!session) {
      this.sendError(ws, new ProtocolViolationError(`unknown sessionId: ${envelope.sessionId}`))
      return
    }

    this.ensureFreshMessageId(envelope.sessionId, envelope.messageId)

    const isJoinKind = envelope.kind === 'JOIN_SESSION' || envelope.kind === 'TALLY_JOIN'
    if (isJoinKind) {
      await this.handleJoin(ws, remoteIp, session, envelope)
      return
    }

    const binding = this.socketBindings.get(ws)
    if (!binding || binding.sessionId !== envelope.sessionId) {
      throw new ProtocolViolationError(
        `socket has not joined session ${envelope.sessionId}`,
      )
    }
    if (binding.trusteeId !== envelope.senderId) {
      throw new ProtocolViolationError(
        `socket is bound to ${binding.trusteeId}, not ${envelope.senderId}`,
      )
    }

    await session.onMessage(envelope)
  }

  private async handleJoin(
    ws: WebSocket,
    remoteIp: string,
    session: CeremonySession,
    envelope: RouterEnvelope,
  ): Promise<void> {
    const existing = this.socketBindings.get(ws)
    if (existing) {
      throw new ProtocolViolationError('socket already joined a session')
    }

    const connections = this.connectionsBySession.get(session.sessionId)!
    const context: SessionJoinContext = {
      ws,
      remoteIp,
      sendTo: (trusteeId, outbound) => this.sendTo(session.sessionId, trusteeId, outbound),
      broadcast: (outbound, excludeId) => this.broadcast(session.sessionId, outbound, excludeId),
    }

    const trusteeId = await session.onJoin(envelope, context)

    const previous = connections.get(trusteeId)
    if (previous && previous !== ws && previous.readyState === WebSocket.OPEN) {
      // Defensive: a peer reconnected while its previous socket was still open.
      // Close the stale one so there is only ever one live socket per trustee.
      previous.close()
    }

    connections.set(trusteeId, ws)
    this.socketBindings.set(ws, { sessionId: session.sessionId, trusteeId })
  }

  private onClose(ws: WebSocket): void {
    const binding = this.socketBindings.get(ws)
    if (!binding) return

    this.socketBindings.delete(ws)

    const connections = this.connectionsBySession.get(binding.sessionId)
    if (connections && connections.get(binding.trusteeId) === ws) {
      connections.delete(binding.trusteeId)
    }

    const session = this.sessions.get(binding.sessionId)
    if (session) {
      try {
        session.onDisconnect(binding.trusteeId)
      } catch (error) {
        this.logger.error('onDisconnect handler threw', {
          sessionId: binding.sessionId,
          trusteeId: binding.trusteeId,
          error: (error as Error).message,
        })
      }
    }
  }

  private ensureFreshMessageId(sessionId: string, messageId: string): void {
    const seen = this.seenMessageIds.get(sessionId)!
    if (seen.has(messageId)) {
      throw new ProtocolViolationError(`duplicate messageId: ${messageId}`)
    }
    seen.add(messageId)
  }

  private sendTo(sessionId: string, trusteeId: string, envelope: RouterEnvelope): boolean {
    const ws = this.connectionsBySession.get(sessionId)?.get(trusteeId)
    if (!ws || ws.readyState !== WebSocket.OPEN) return false
    ws.send(JSON.stringify(envelope))
    return true
  }

  private broadcast(sessionId: string, envelope: RouterEnvelope, excludeId?: string): void {
    const connections = this.connectionsBySession.get(sessionId)
    if (!connections) return
    const payload = JSON.stringify(envelope)
    for (const [trusteeId, ws] of connections.entries()) {
      if (excludeId && trusteeId === excludeId) continue
      if (ws.readyState === WebSocket.OPEN) ws.send(payload)
    }
  }

  private sendError(ws: WebSocket, error: Error): void {
    if (ws.readyState !== WebSocket.OPEN) return
    const message = error instanceof RouterError ? error.publicMessage : error.message
    this.logger.warn('protocol error', { error: message })
    ws.send(JSON.stringify({ error: message }))
  }

  private runHeartbeat(): void {
    if (!this.wss) return
    for (const ws of this.wss.clients) {
      if (!this.liveSockets.has(ws)) {
        // No pong since the previous tick — connection is presumed dead.
        const binding = this.socketBindings.get(ws)
        this.logger.warn('terminating stale ws', binding ?? {})
        ws.terminate()
        continue
      }
      this.liveSockets.delete(ws)
      try {
        ws.ping()
      } catch (error) {
        this.logger.warn('ping failed', { error: (error as Error).message })
      }
    }
  }

  private resolveClientIp(request: IncomingMessage): string {
    const peerIp = normaliseIp(request.socket.remoteAddress ?? '')
    if (this.options.trustProxyHops <= 0) return peerIp

    const header = request.headers['x-forwarded-for']
    const list = Array.isArray(header) ? header.join(',') : header ?? ''
    const hops = list.split(',').map((entry) => normaliseIp(entry.trim())).filter((entry) => entry.length > 0)
    if (hops.length === 0) return peerIp

    // X-Forwarded-For appends from the left: client, proxy1, proxy2, ...
    // We trust the rightmost `trustProxyHops` entries as proxies and take the
    // entry just before them as the real client IP.
    const offsetFromRight = Math.min(this.options.trustProxyHops, hops.length)
    const realClient = hops[hops.length - offsetFromRight - 1] ?? hops[0]
    return realClient
  }
}

function normaliseIp(ipAddress: string): string {
  if (ipAddress === '::1') return '127.0.0.1'
  return ipAddress.startsWith('::ffff:') ? ipAddress.slice(7) : ipAddress
}

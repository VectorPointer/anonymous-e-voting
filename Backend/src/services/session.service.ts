import crypto from 'node:crypto'
import { eq, and, isNull, gt } from 'drizzle-orm'
import { db } from '../db/client.js'
import { authSessions } from '../db/schema/index.js'
import { UnauthorizedError } from '../lib/errors.js'

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex')
}

class SessionService {
  async create(opts: {
    sessionId: string
    userId: string
    provider: string
    refreshTokenRaw: string
    expiresAt: Date
    ip?: string
    userAgent?: string
  }): Promise<string> {
    const [session] = await db
      .insert(authSessions)
      .values({
        id: opts.sessionId,
        userId: opts.userId,
        provider: opts.provider,
        refreshTokenHash: hashToken(opts.refreshTokenRaw),
        expiresAt: opts.expiresAt,
        ip: opts.ip ?? null,
        userAgent: opts.userAgent?.slice(0, 512) ?? null,
      })
      .returning({ id: authSessions.id })

    return session.id
  }

  async rotateRefreshToken(
    sessionId: string,
    oldRefreshTokenRaw: string,
    newRefreshTokenRaw: string,
    newExpiresAt: Date,
    meta?: {
      ip?: string
      userAgent?: string
    },
  ): Promise<void> {
    const [session] = await db
      .select()
      .from(authSessions)
      .where(
        and(
          eq(authSessions.id, sessionId),
          isNull(authSessions.revokedAt),
          gt(authSessions.expiresAt, new Date()),
        ),
      )
      .limit(1)

    if (!session) {
      throw new UnauthorizedError('Session not found or expired')
    }

    // Verify the old refresh token matches
    const oldHash = hashToken(oldRefreshTokenRaw)
    if (session.refreshTokenHash !== oldHash) {
      // Possible token reuse attack — revoke the session immediately
      await this.revoke(sessionId)
      throw new UnauthorizedError('Refresh token reuse detected — session revoked')
    }

    // Rotate: update hash and extend expiration
    await db
      .update(authSessions)
      .set({
        refreshTokenHash: hashToken(newRefreshTokenRaw),
        expiresAt: newExpiresAt,
        lastUsedAt: new Date(),
        ip: meta?.ip ?? session.ip,
        userAgent: meta?.userAgent?.slice(0, 512) ?? session.userAgent,
      })
      .where(eq(authSessions.id, sessionId))
  }

  async revoke(sessionId: string): Promise<void> {
    await db
      .update(authSessions)
      .set({ revokedAt: new Date() })
      .where(eq(authSessions.id, sessionId))
  }

  async revokeAllForUser(userId: string): Promise<void> {
    await db
      .update(authSessions)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(authSessions.userId, userId),
          isNull(authSessions.revokedAt),
        ),
      )
  }

  async isValid(sessionId: string): Promise<boolean> {
    const [session] = await db
      .select({ id: authSessions.id })
      .from(authSessions)
      .where(
        and(
          eq(authSessions.id, sessionId),
          isNull(authSessions.revokedAt),
          gt(authSessions.expiresAt, new Date()),
        ),
      )
      .limit(1)

    return !!session
  }
}

export const sessionService = new SessionService()

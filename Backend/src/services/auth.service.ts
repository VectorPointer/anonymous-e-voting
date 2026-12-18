import crypto from 'node:crypto'
import bcrypt from 'bcrypt'
import { eq } from 'drizzle-orm'
import { db } from '../db/client.js'
import { users } from '../db/schema/index.js'
import { jwtService } from './jwt.service.js'
import { sessionService } from './session.service.js'
import { BadRequestError, ConflictError, UnauthorizedError } from '../lib/errors.js'
import type { AuthResponse, AuthProviderId, AuthProviderAvailability } from '../types/index.js'

const SALT_ROUNDS = 12
const DUMMY_PASSWORD_HASH = '$2b$12$A5h3BAuN2tT/1c2v1JQJkOar.a2UK.oHDgtUvz7OIM0FLYHLx0tAC'

const PASSWORD_MIN_LENGTH = 8
const PASSWORD_MAX_LENGTH = 128

const PROVIDERS: AuthProviderAvailability[] = [
  { id: 'password', enabled: true, label: 'Email & Password' },
  { id: 'google', enabled: false, label: 'Google' },
]

interface RequestMeta {
  ip?: string
  userAgent?: string
}

class AuthService {
  getProviders(): AuthProviderAvailability[] {
    return PROVIDERS
  }

  async register(
    email: string,
    password: string,
    name: string | undefined,
    meta: RequestMeta,
  ): Promise<AuthResponse> {
    const normalizedEmail = email.toLowerCase().trim()

    // Check if email already exists
    const [existing] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, normalizedEmail))
      .limit(1)

    if (existing) {
      throw new ConflictError('Email already registered')
    }

    // Validate password strength
    if (password.length < PASSWORD_MIN_LENGTH || password.length > PASSWORD_MAX_LENGTH) {
      throw new BadRequestError(`Password must be between ${PASSWORD_MIN_LENGTH} and ${PASSWORD_MAX_LENGTH} characters`)
    }

    // Hash password
    const passwordHash = await bcrypt.hash(password, SALT_ROUNDS)

    // Create user
    const [user] = await db
      .insert(users)
      .values({
        email: normalizedEmail,
        passwordHash,
        name: name?.trim() || null,
      })
      .returning({
        id: users.id,
        email: users.email,
        name: users.name,
      })

    return this.createSessionAndTokens(user, 'password', meta)
  }

  async login(
    email: string,
    password: string,
    meta: RequestMeta,
  ): Promise<AuthResponse> {
    const normalizedEmail = email.toLowerCase().trim()

    // Find user
    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.email, normalizedEmail))
      .limit(1)

    if (!user) {
      await bcrypt.compare(password, DUMMY_PASSWORD_HASH)
      throw new UnauthorizedError('Invalid email or password')
    }

    // Compare password (constant-time via bcrypt)
    const isValid = await bcrypt.compare(password, user.passwordHash)
    if (!isValid) {
      throw new UnauthorizedError('Invalid email or password')
    }

    return this.createSessionAndTokens(
      { id: user.id, email: user.email, name: user.name },
      'password',
      meta,
    )
  }

  async refresh(
    refreshToken: string,
    meta: RequestMeta,
  ): Promise<AuthResponse> {
    const payload = jwtService.verifyRefreshToken(refreshToken)
    if (!payload) {
      throw new UnauthorizedError('Invalid or expired refresh token')
    }

    // Verify user still exists
    const [user] = await db
      .select({
        id: users.id,
        email: users.email,
        name: users.name,
      })
      .from(users)
      .where(eq(users.id, payload.userId))
      .limit(1)

    if (!user) {
      throw new UnauthorizedError('User no longer exists')
    }

    // Generate new tokens first so we have the raw refresh token
    const tokens = jwtService.generateTokens({
      userId: user.id,
      email: user.email,
      sessionId: payload.sessionId,
    })

    // Rotate the refresh token in the session (validates old, stores new)
    await sessionService.rotateRefreshToken(
      payload.sessionId,
      refreshToken,
      tokens.refreshToken,
      tokens.refreshTokenExpiresAtDate,
      meta,
    )

    return {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      accessTokenExpiresAt: tokens.accessTokenExpiresAt,
      refreshTokenExpiresAt: tokens.refreshTokenExpiresAt,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
      },
      provider: 'password',
    }
  }

  async logout(sessionId: string): Promise<void> {
    await sessionService.revoke(sessionId)
  }

  async getMe(userId: string) {
    const [user] = await db
      .select({
        id: users.id,
        email: users.email,
        name: users.name,
        createdAt: users.createdAt,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1)

    if (!user) {
      throw new UnauthorizedError('User not found')
    }

    return user
  }

  // ──────────────────────────────────────────────────────────
  // Internal
  // ──────────────────────────────────────────────────────────

  private async createSessionAndTokens(
    user: { id: string; email: string; name: string | null },
    provider: AuthProviderId,
    meta: RequestMeta,
  ): Promise<AuthResponse> {
    const sessionId = crypto.randomUUID()
    const tokens = jwtService.generateTokens({
      userId: user.id,
      email: user.email,
      sessionId,
    })

    await sessionService.create({
      sessionId,
      userId: user.id,
      provider,
      refreshTokenRaw: tokens.refreshToken,
      expiresAt: tokens.refreshTokenExpiresAtDate,
      ip: meta.ip,
      userAgent: meta.userAgent,
    })

    return {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      accessTokenExpiresAt: tokens.accessTokenExpiresAt,
      refreshTokenExpiresAt: tokens.refreshTokenExpiresAt,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
      },
      provider,
    }
  }
}

export const authService = new AuthService()

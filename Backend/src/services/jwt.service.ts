import jwt from 'jsonwebtoken'
import { jwtConfig } from '../config/jwt.js'
import type { JwtPayload } from '../types/index.js'

function parseExpiry(expiresIn: string): number {
  const match = expiresIn.match(/^(\d+)([smhd])$/)
  if (!match) return 900
  const [, num, unit] = match
  const multipliers: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86400 }
  return Number(num) * (multipliers[unit] ?? 60)
}

class JwtService {
  signAccessToken(payload: JwtPayload): { token: string; expiresAt: Date } {
    const token = jwt.sign(payload, jwtConfig.secret, {
      expiresIn: jwtConfig.expiresIn as jwt.SignOptions['expiresIn'],
      issuer: jwtConfig.issuer,
      audience: jwtConfig.audience,
      subject: payload.userId,
    })
    const expiresAt = new Date(Date.now() + parseExpiry(jwtConfig.expiresIn) * 1000)
    return { token, expiresAt }
  }

  signRefreshToken(payload: JwtPayload): { token: string; expiresAt: Date } {
    const token = jwt.sign(payload, jwtConfig.refreshSecret, {
      expiresIn: jwtConfig.refreshExpiresIn as jwt.SignOptions['expiresIn'],
      issuer: jwtConfig.issuer,
      audience: jwtConfig.audience,
      subject: payload.userId,
    })
    const expiresAt = new Date(Date.now() + parseExpiry(jwtConfig.refreshExpiresIn) * 1000)
    return { token, expiresAt }
  }

  verifyAccessToken(token: string): JwtPayload | null {
    try {
      const decoded = jwt.verify(token, jwtConfig.secret, {
        issuer: jwtConfig.issuer,
        audience: jwtConfig.audience,
      }) as JwtPayload & jwt.JwtPayload
      return { userId: decoded.userId, email: decoded.email, sessionId: decoded.sessionId }
    } catch {
      return null
    }
  }

  verifyRefreshToken(token: string): JwtPayload | null {
    try {
      const decoded = jwt.verify(token, jwtConfig.refreshSecret, {
        issuer: jwtConfig.issuer,
        audience: jwtConfig.audience,
      }) as JwtPayload & jwt.JwtPayload
      return { userId: decoded.userId, email: decoded.email, sessionId: decoded.sessionId }
    } catch {
      return null
    }
  }

  generateTokens(payload: JwtPayload) {
    const access = this.signAccessToken(payload)
    const refresh = this.signRefreshToken(payload)
    return {
      accessToken: access.token,
      refreshToken: refresh.token,
      accessTokenExpiresAt: access.expiresAt.toISOString(),
      refreshTokenExpiresAt: refresh.expiresAt.toISOString(),
      refreshTokenExpiresAtDate: refresh.expiresAt,
    }
  }
}

export const jwtService = new JwtService()

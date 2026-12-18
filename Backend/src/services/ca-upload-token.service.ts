import jwt from 'jsonwebtoken'
import { env } from '../config/env.js'

interface CaUploadGrant {
  accessToken: string
  expiresAt: string
}

interface CaUploadTokenPayload {
  purpose: 'ca-census-upload'
  portalElectionId: string
  userId: string
  email: string
}

function parseExpiry(expiresIn: string): number {
  const match = expiresIn.match(/^(\d+)([smhd])$/)
  if (!match) return 300
  const [, num, unit] = match
  const multipliers: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86400 }
  return Number(num) * (multipliers[unit] ?? 60)
}

class CaUploadTokenService {
  issue(portalElectionId: string, userId: string, email: string): CaUploadGrant {
    const payload: CaUploadTokenPayload = {
      purpose: 'ca-census-upload',
      portalElectionId,
      userId,
      email,
    }

    const accessToken = jwt.sign(payload, env.CA_UPLOAD_JWT_SECRET, {
      expiresIn: env.CA_UPLOAD_JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'],
      issuer: env.CA_UPLOAD_JWT_ISSUER,
      audience: env.CA_UPLOAD_JWT_AUDIENCE,
      subject: userId,
    })

    const expiresAt = new Date(Date.now() + parseExpiry(env.CA_UPLOAD_JWT_EXPIRES_IN) * 1000).toISOString()

    return {
      accessToken,
      expiresAt,
    }
  }
}

export const caUploadTokenService = new CaUploadTokenService()

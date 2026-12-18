import type { Request, Response, NextFunction } from 'express'
import { jwtService } from '../services/jwt.service.js'
import { sessionService } from '../services/session.service.js'
import { UnauthorizedError } from '../lib/errors.js'

export interface AuthenticatedRequest extends Request {
  userId: string
  userEmail: string
  sessionId: string
}

export async function optionalAuthMiddleware(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization
  if (header?.startsWith('Bearer ')) {
    const token = header.slice(7)
    const payload = jwtService.verifyAccessToken(token)
    if (payload) {
      const valid = await sessionService.isValid(payload.sessionId)
      if (valid) {
        const authReq = req as AuthenticatedRequest
        authReq.userId = payload.userId
        authReq.userEmail = payload.email
        authReq.sessionId = payload.sessionId
      }
    }
  }
  next()
}

export async function authMiddleware(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization
  if (!header || !header.startsWith('Bearer ')) {
    throw new UnauthorizedError('Missing or invalid authorization header')
  }

  const token = header.slice(7)
  const payload = jwtService.verifyAccessToken(token)
  if (!payload) {
    throw new UnauthorizedError('Invalid or expired token')
  }

  // Verify the session is still valid (not revoked, not expired)
  const valid = await sessionService.isValid(payload.sessionId)
  if (!valid) {
    throw new UnauthorizedError('Session has been revoked')
  }

  const authReq = req as AuthenticatedRequest
  authReq.userId = payload.userId
  authReq.userEmail = payload.email
  authReq.sessionId = payload.sessionId
  next()
}

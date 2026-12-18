import * as crypto from 'node:crypto'
import type { NextFunction, Request, Response } from 'express'
import { UnauthorizedError } from '../domain/errors.js'

/**
 * Express middleware that enforces a Bearer-token API key for admin
 * endpoints (`POST /api/v1/tally`, `DELETE /api/v1/tally/:id`).
 *
 * The comparison is constant-time to avoid leaking the secret length
 * through response timing. When `expectedApiKey` is `null` (development
 * mode, `ROUTER_REQUIRE_ADMIN_AUTH=false`) the middleware lets every
 * request through.
 */
export function createAdminAuthMiddleware(expectedApiKey: string | null) {
  if (expectedApiKey === null) {
    return (_req: Request, _res: Response, next: NextFunction) => next()
  }

  const expectedBytes = Buffer.from(expectedApiKey, 'utf8')

  return (req: Request, _res: Response, next: NextFunction) => {
    const header = req.header('authorization') ?? ''
    const match = /^Bearer\s+(.+)$/i.exec(header.trim())
    if (!match) {
      next(new UnauthorizedError('admin endpoints require a Bearer token'))
      return
    }
    const presented = Buffer.from(match[1].trim(), 'utf8')
    if (presented.length !== expectedBytes.length
        || !crypto.timingSafeEqual(presented, expectedBytes)) {
      next(new UnauthorizedError('invalid admin api key'))
      return
    }
    next()
  }
}

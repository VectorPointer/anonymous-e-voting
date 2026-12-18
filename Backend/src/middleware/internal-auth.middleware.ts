import { randomUUID } from 'node:crypto'
import type { Request, Response, NextFunction } from 'express'
import { env } from '../config/env.js'
import { UnauthorizedError } from '../lib/errors.js'

export interface InternalRequestContext {
  callerService: string
  traceId: string
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      internal?: InternalRequestContext
    }
  }
}

export function internalAuthMiddleware(req: Request, _res: Response, next: NextFunction): void {
  const header = req.headers.authorization
  if (!header || !header.startsWith('Bearer ')) {
    throw new UnauthorizedError('Missing or invalid authorization header')
  }

  const token = header.slice(7)
  if (token !== env.INTERNAL_API_KEY) {
    throw new UnauthorizedError('Invalid internal API key')
  }

  const callerService = (req.headers['x-caller-service'] as string | undefined)?.trim() ?? 'unknown'
  const traceId = (req.headers['x-request-id'] as string | undefined)?.trim() ?? randomUUID()

  req.internal = { callerService, traceId }
  next()
}

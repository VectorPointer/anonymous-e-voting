import type { Request, Response, NextFunction } from 'express'
import { AppError } from '../lib/errors.js'
import { logger } from '../lib/logger.js'
import { env } from '../config/env.js'

function internalCode(err: AppError): string {
  if (err.statusCode === 400 && !err.code) {
    return 'VALIDATION_ERROR'
  }
  return err.code ?? 'INTERNAL_ERROR'
}

export function errorHandler(err: Error, req: Request, res: Response, _next: NextFunction): void {
  void _next

  if (err instanceof AppError) {
    if (req.internal) {
      res.status(err.statusCode).json({
        code: internalCode(err),
        message: err.message,
        service: 'backend',
        traceId: req.internal.traceId,
      })
      return
    }

    res.status(err.statusCode).json({
      message: err.message,
      code: err.code,
    })
    return
  }

  logger.error('Unhandled error', {
    message: err.message,
    stack: env.NODE_ENV === 'development' ? err.stack : undefined,
  })

  res.status(500).json({
    message: 'Internal server error',
    code: 'INTERNAL_ERROR',
    ...(req.internal ? { service: 'backend', traceId: req.internal.traceId } : {}),
  })
}

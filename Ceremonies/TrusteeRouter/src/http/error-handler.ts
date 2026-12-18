import type { ErrorRequestHandler } from 'express'
import { RouterError } from '../domain/errors.js'
import type { Logger } from '../domain/logger.js'

/**
 * Final-stage Express error handler. Translates `RouterError` subclasses
 * into stable JSON responses, and masks any unexpected error as a 500.
 */
export function createErrorHandler(logger: Logger): ErrorRequestHandler {
  return (error, _req, res, _next) => {
    if (res.headersSent) {
      return
    }
    if (error instanceof RouterError) {
      res.status(error.httpStatus).json({ code: error.code, message: error.publicMessage })
      return
    }
    const message = error instanceof Error ? error.message : String(error)
    logger.error('unhandled http error', { error: message })
    res.status(500).json({ code: 'INTERNAL_ERROR', message: 'internal error' })
  }
}

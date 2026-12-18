import type { Request, Response, NextFunction } from 'express'
import { ZodSchema, ZodError } from 'zod'

interface ValidationSchemas {
  body?: ZodSchema
  params?: ZodSchema
  query?: ZodSchema
}

export function validate(schemas: ValidationSchemas) {
  return (req: Request, res: Response, next: NextFunction): void => {
    try {
      if (schemas.body) {
        req.body = schemas.body.parse(req.body)
      }
      if (schemas.params) {
        req.params = schemas.params.parse(req.params) as Record<string, string>
      }
      if (schemas.query) {
        // Express 5 turned req.query into a read-only getter; redefining the
        // property is the only way to swap in the parsed value without mutating
        // an object the router still treats as immutable.
        Object.defineProperty(req, 'query', {
          value: schemas.query.parse(req.query) as Record<string, string>,
          writable: true,
          configurable: true,
        })
      }
      next()
    } catch (error) {
      if (error instanceof ZodError) {
        if (req.internal) {
          res.status(400).json({
            code: 'VALIDATION_ERROR',
            message: 'Validation failed',
            service: 'backend',
            traceId: req.internal.traceId,
            details: error.errors.map(e => ({
              field: e.path.join('.'),
              message: e.message,
            })),
          })
          return
        }

        res.status(400).json({
          message: 'Validation failed',
          code: 'VALIDATION_ERROR',
          details: error.errors.map(e => ({
            field: e.path.join('.'),
            message: e.message,
          })),
        })
        return
      }
      next(error)
    }
  }
}

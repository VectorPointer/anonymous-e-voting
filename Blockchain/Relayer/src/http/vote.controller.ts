import type { Request, Response } from 'express'
import { RelayerError } from '../domain/errors.js'
import type { CastVote } from '../use-cases/cast-vote.js'

/**
 * Thin HTTP adapter: parses the request, delegates to the CastVote
 * use-case, and maps domain errors to stable HTTP responses. No
 * knowledge of crypto, chain, or receipt details lives here.
 */
export function createVoteController(castVote: CastVote) {
  return async function handleVoteSubmission(req: Request, res: Response): Promise<Response> {
    const started = Date.now()
    console.log('[relayer] POST /api/votes received')
    try {
      const acceptance = await castVote.execute(req.body)
      console.log(`[relayer] vote accepted in ${Date.now() - started} ms (receipt=${acceptance.receiptId})`)
      return res.status(202).json(acceptance)
    } catch (error) {
      if (error instanceof RelayerError) {
        console.warn(`[relayer] vote rejected in ${Date.now() - started} ms (${error.code}): ${error.publicMessage}`)
        return res.status(error.httpStatus).json({
          code: error.code,
          message: error.publicMessage,
        })
      }
      console.error(`[relayer] unhandled vote error after ${Date.now() - started} ms:`, error)
      return res.status(500).json({
        code: 'INTERNAL_ERROR',
        message: 'Internal server error during vote processing',
      })
    }
  }
}

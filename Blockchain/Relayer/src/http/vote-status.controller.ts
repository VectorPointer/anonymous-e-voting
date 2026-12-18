import type { Request, Response } from 'express'
import { RelayerError } from '../domain/errors.js'
import type { GetVoteStatus } from '../use-cases/get-vote-status.js'

export function createVoteStatusController(getVoteStatus: GetVoteStatus) {
  return async function handleVoteStatus(req: Request, res: Response): Promise<Response> {
    try {
      const status = await getVoteStatus.execute(req.body)
      return res.status(200).json(status)
    } catch (error) {
      if (error instanceof RelayerError) {
        return res.status(error.httpStatus).json({
          code: error.code,
          message: error.publicMessage,
        })
      }

      console.error('[relayer] unhandled vote-status error:', error)
      return res.status(500).json({
        code: 'INTERNAL_ERROR',
        message: 'Internal server error while reading vote status',
      })
    }
  }
}

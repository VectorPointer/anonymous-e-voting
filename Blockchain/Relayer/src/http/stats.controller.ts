import type { Request, Response } from 'express'
import { RelayerError } from '../domain/errors.js'
import type { ChainRuntimeManager } from '../services/chain-runtime-manager.service.js'
import type { ElectionResolverService } from '../services/election-resolver.service.js'

/**
 * Read-only stats for an election contract. Lets the Backend surface
 * live vote counts to UIs without adding ethers/RPC dependencies there.
 * Input is the protocol election id so callers don't need to know the
 * on-chain address; the relayer resolves it via its election registry
 * and obtains the chain client from the runtime manager.
 */
export function createStatsController(
  electionResolver: ElectionResolverService,
  manager: ChainRuntimeManager,
) {
  return async function handleStats(req: Request, res: Response): Promise<Response> {
    const portalElectionId = typeof req.params.portalElectionId === 'string' ? req.params.portalElectionId.trim() : ''
    if (portalElectionId.length === 0) {
      return res.status(400).json({ code: 'INVALID_PAYLOAD', message: 'portalElectionId is required' })
    }

    try {
      const election = await electionResolver.resolve(portalElectionId)
      const lease = manager.inspectLease(election.chainRef)
      if (!lease) {
        return res.status(503).json({
          code: 'BLOCKCHAIN_UNAVAILABLE',
          message: `No chain runtime for chainRef '${election.chainRef}'.`,
        })
      }
      try {
        const { client } = lease
        await client.verifyChainId()
        const voteCount = await client.getVoteCount(election.electionAddress)
        return res.status(200).json({
          portalElectionId: election.portalElectionId,
          electionAddress: election.electionAddress,
          chainRef: election.chainRef,
          chainId: election.chainId,
          voteCount,
        })
      } finally {
        lease.release()
      }
    } catch (error) {
      if (error instanceof RelayerError) {
        return res.status(error.httpStatus).json({ code: error.code, message: error.publicMessage })
      }
      console.error('[relayer] unhandled stats error:', error)
      return res.status(500).json({ code: 'INTERNAL_ERROR', message: 'Internal server error while reading vote count' })
    }
  }
}

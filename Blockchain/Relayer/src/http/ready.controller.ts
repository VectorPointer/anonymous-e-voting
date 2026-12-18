import type { Request, Response } from 'express'
import { ConfigurationMissingError, RelayerError } from '../domain/errors.js'
import type { ChainRuntimeManager } from '../services/chain-runtime-manager.service.js'
import type { ElectionResolverService } from '../services/election-resolver.service.js'

interface ReadyBody {
  ready: boolean
  reason?: string
  chainReachable: boolean
  contractResponsive: boolean
  signerFunded: boolean
  signerAddress?: string
  portalElectionId?: string
  electionAddress?: string
  chainRef?: string
  chainId?: number
  tier?: string
}

function notReady(reason: string, extra: Partial<ReadyBody> = {}): ReadyBody {
  return {
    ready: false,
    reason,
    chainReachable: false,
    contractResponsive: false,
    signerFunded: false,
    ...extra,
  }
}

/**
 * Readiness probe for a specific election. "Ready" means every
 * dependency the relayer needs to publish a vote for this election is
 * live, end-to-end:
 *   1. the dynamic registry entry exists and points at a vote-keys
 *      bundle (so the use-case can verify proofs off-chain);
 *   2. the chain RPC answers within a short timeout (transport layer);
 *   3. the deployed voting contract answers a read call (the address
 *      actually holds code that matches the canonical ABI);
 *   4. the signer has enough balance to pay gas.
 *
 * Backend uses this to gate the OPEN transition and to downgrade the
 * effective state surfaced to voters to CONFIGURING while any of the
 * legs is down.
 */
export function createElectionReadyController(
  electionResolver: ElectionResolverService,
  manager: ChainRuntimeManager,
) {
  return async function handleReady(req: Request, res: Response): Promise<Response> {
    const portalElectionId = typeof req.params.portalElectionId === 'string' ? req.params.portalElectionId.trim() : ''
    if (portalElectionId.length === 0) {
      return res.status(400).json({ code: 'INVALID_PAYLOAD', message: 'portalElectionId is required' })
    }

    try {
      const election = await electionResolver.resolve(portalElectionId)
      if (!election.voteKeysBundle) {
        return res.status(200).json(notReady('Backend has not published a vote-keys bundle for this election yet.'))
      }

      // Probe the chain for this election (bypass backoff — readiness intentionally checks DOWN chains)
      const lease = manager.inspectLease(election.chainRef)
      if (!lease) {
        return res.status(200).json(notReady(
          `No chain runtime for chainRef '${election.chainRef}'.`,
          { chainRef: election.chainRef },
        ))
      }

      try {
        const { client } = lease
        try {
          await client.verifyChainId()
        } catch (error) {
          const reason = getReadyErrorMessage(error)
          return res.status(200).json(notReady(
            `Blockchain RPC chain identity is invalid: ${reason}`,
            { chainRef: election.chainRef, chainId: election.chainId },
          ))
        }

        const chainReachable = await client.ping()
        if (!chainReachable) {
          return res.status(200).json(notReady(
            'Blockchain RPC is unreachable from the relayer.',
            { chainRef: election.chainRef, chainId: election.chainId },
          ))
        }

        try {
          await client.getVoteCount(election.electionAddress)
        } catch (error) {
          const reason = getReadyErrorMessage(error)
          return res.status(200).json(notReady(
            `Voting contract at ${election.electionAddress} is not responsive: ${reason}`,
            { chainReachable: true, chainRef: election.chainRef, chainId: election.chainId },
          ))
        }

        const funding = await client.getSignerFundingStatus()
        if (funding.balanceWei === 0n) {
          return res.status(200).json(notReady(
            `Relayer signer ${funding.address} has no balance on chain '${election.chainRef}'. `
            + 'Check genesis alloc or fund the signer address.',
            {
              chainReachable: true,
              contractResponsive: true,
              signerAddress: funding.address,
              chainRef: election.chainRef,
              chainId: election.chainId,
            },
          ))
        }

        const body: ReadyBody = {
          ready: true,
          chainReachable: true,
          contractResponsive: true,
          signerFunded: true,
          signerAddress: funding.address,
          portalElectionId: election.portalElectionId,
          electionAddress: election.electionAddress,
          chainRef: election.chainRef,
          chainId: election.chainId,
          tier: election.tier,
        }
        return res.status(200).json(body)
      } finally {
        lease.release()
      }
    } catch (error) {
      if (error instanceof ConfigurationMissingError) {
        return res.status(200).json(notReady(error.publicMessage))
      }
      if (error instanceof RelayerError) {
        return res.status(error.httpStatus).json({ code: error.code, message: error.publicMessage })
      }
      console.error('[relayer] unhandled ready error:', error)
      return res.status(500).json({ code: 'INTERNAL_ERROR', message: 'Internal server error while checking readiness' })
    }
  }
}

/**
 * Per-chain readiness probe (plan §12). Returns the chain health snapshot
 * plus a live ping result. Backend or monitoring can use this to check
 * whether a specific chain is operational without referencing an election.
 */
export function createChainReadyController(manager: ChainRuntimeManager) {
  return async function handleChainReady(req: Request, res: Response): Promise<Response> {
    const chainRef = typeof req.params.chainRef === 'string' ? req.params.chainRef.trim() : ''
    if (chainRef.length === 0) {
      return res.status(400).json({ code: 'INVALID_PAYLOAD', message: 'chainRef is required' })
    }

    const snapshot = manager.snapshot(chainRef)
    if (!snapshot) {
      return res.status(404).json({ code: 'CHAIN_NOT_FOUND', message: `Chain '${chainRef}' is not registered.` })
    }

    const lease = manager.inspectLease(chainRef)
    let reachable = false
    let chainIdValid = false
    let reason: string | null = null
    if (lease) {
      try {
        const { client } = lease
        try {
          await client.verifyChainId()
          chainIdValid = true
        } catch (error) {
          reason = getReadyErrorMessage(error)
        }
        reachable = await client.ping()
      } finally {
        lease.release()
      }
    }

    return res.status(200).json({
      ready: snapshot.status === 'up' && reachable && chainIdValid,
      ...snapshot,
      reachable,
      chainIdValid,
      reason,
    })
  }
}

function getReadyErrorMessage(error: unknown): string {
  if (error instanceof RelayerError) return error.publicMessage
  return error instanceof Error ? error.message : String(error)
}

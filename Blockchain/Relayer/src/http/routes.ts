import { Router } from 'express'
import type { ChainRuntimeManager } from '../services/chain-runtime-manager.service.js'
import type { ElectionResolverService } from '../services/election-resolver.service.js'
import type { CastVote } from '../use-cases/cast-vote.js'
import type { GetVoteStatus } from '../use-cases/get-vote-status.js'
import { createChainReadyController, createElectionReadyController } from './ready.controller.js'
import { createStatsController } from './stats.controller.js'
import { createVoteController } from './vote.controller.js'
import { createVoteStatusController } from './vote-status.controller.js'
import {
  createAdminDisableController,
  createAdminDrainController,
  createAdminEnableController,
} from './admin.controller.js'

export interface RouterDependencies {
  castVote: CastVote
  getVoteStatus: GetVoteStatus
  electionResolver: ElectionResolverService
  chainRuntimeManager: ChainRuntimeManager
  voteStore: import('../services/vote-intent-store.service.js').VoteIntentStore
}

export interface InternalRouterDependencies {
  chainRuntimeManager: ChainRuntimeManager
  voteStore: import('../services/vote-intent-store.service.js').VoteIntentStore
  internalApiKey: string
}

export function createRouter(deps: RouterDependencies): Router {
  const router = Router()
  router.post('/votes', createVoteController(deps.castVote))
  router.post('/vote-status', createVoteStatusController(deps.getVoteStatus))
  router.get(
    '/elections/:portalElectionId/stats',
    createStatsController(deps.electionResolver, deps.chainRuntimeManager),
  )
  router.get(
    '/elections/:portalElectionId/ready',
    createElectionReadyController(deps.electionResolver, deps.chainRuntimeManager),
  )
  router.get(
    '/chains/:chainRef/ready',
    createChainReadyController(deps.chainRuntimeManager),
  )
  return router
}

export function createInternalRouter(deps: InternalRouterDependencies): Router {
  const router = Router()
  const adminDeps = {
    internalApiKey: deps.internalApiKey,
    chainRuntimeManager: deps.chainRuntimeManager,
    voteStore: deps.voteStore,
  }
  router.get('/relayer/chains/:chainRef/drain', createAdminDrainController(adminDeps))
  router.post('/relayer/chains/:chainRef/disable', createAdminDisableController(adminDeps))
  router.post('/relayer/chains/:chainRef/enable', createAdminEnableController(adminDeps))
  return router
}

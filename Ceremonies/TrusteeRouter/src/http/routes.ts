import { Router, type RequestHandler } from 'express'
import { createTallyController, type TallyControllerDeps } from './tally.controller.js'

export interface RouterDependencies {
  readonly tally: TallyControllerDeps
  readonly adminAuth: RequestHandler
}

export function createHttpRouter(deps: RouterDependencies): Router {
  const router = Router()
  const tally = createTallyController(deps.tally)

  router.get('/api/v1/tally/:tallyId', (req, res) => { tally.get(req, res) })
  router.post('/api/v1/tally', deps.adminAuth, (req, res) => { void tally.create(req, res) })
  router.delete('/api/v1/tally/:tallyId', deps.adminAuth, (req, res) => { tally.delete(req, res) })

  return router
}

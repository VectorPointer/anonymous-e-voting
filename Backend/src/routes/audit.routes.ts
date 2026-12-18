import { Router } from 'express'
import { z } from 'zod'
import { auditController } from '../controllers/audit.controller.js'
import { authMiddleware } from '../middleware/auth.middleware.js'
import { requireElectionAuditor } from '../middleware/require-election-auditor.middleware.js'
import { validate } from '../middleware/validate.middleware.js'

const router = Router({ mergeParams: true })

const idParamSchema = z.object({
  id: z.string().uuid('Invalid election ID'),
})

router.use(authMiddleware)
router.use(validate({ params: idParamSchema }))
router.use((req, res, next) => { void requireElectionAuditor(req, res, next).catch(next) })

router.get('/overview', (req, res, next) => { auditController.getOverview(req, res).catch(next) })
router.get('/roster', (req, res, next) => { auditController.getRoster(req, res).catch(next) })
router.get('/registrations', (req, res, next) => { auditController.getRegistrations(req, res).catch(next) })
router.get('/census', (req, res, next) => { auditController.getCensus(req, res).catch(next) })
router.get('/tally', (req, res, next) => { auditController.getTally(req, res).catch(next) })
router.get('/chain', (req, res, next) => { auditController.getChain(req, res).catch(next) })
router.get('/chain-log', (req, res, next) => { auditController.getChainLog(req, res).catch(next) })
router.get('/bundle', (req, res, next) => { auditController.getBundle(req, res).catch(next) })

export default router

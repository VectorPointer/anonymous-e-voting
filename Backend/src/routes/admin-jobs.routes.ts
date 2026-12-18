import { Router } from 'express'
import { z } from 'zod'
import { adminJobsController } from '../controllers/admin-jobs.controller.js'
import { authMiddleware } from '../middleware/auth.middleware.js'
import { requireElectionAdmin } from '../middleware/require-election-admin.middleware.js'
import { validate } from '../middleware/validate.middleware.js'

const router = Router({ mergeParams: true })

const electionParamSchema = z.object({
  electionId: z.string().uuid('Invalid election ID'),
})

const jobParamSchema = electionParamSchema.extend({
  jobId: z.string().uuid('Invalid job ID'),
})

const logsQuerySchema = z.object({
  cursor: z.string().regex(/^\d+$/).optional(),
})

router.use(authMiddleware)
router.use(validate({ params: electionParamSchema }))
router.use((req, res, next) => { void requireElectionAdmin(req as never, res, next) })

router.post('/deploy',
  (req, res, next) => { adminJobsController.deployContract(req, res).catch(next) },
)

router.post('/publish-tally',
  (req, res, next) => { adminJobsController.publishTally(req, res).catch(next) },
)

router.get('/',
  (req, res, next) => { adminJobsController.list(req, res).catch(next) },
)

router.get('/:jobId',
  validate({ params: jobParamSchema }),
  (req, res, next) => { adminJobsController.getById(req, res).catch(next) },
)

router.get('/:jobId/logs',
  validate({ params: jobParamSchema, query: logsQuerySchema }),
  (req, res, next) => { adminJobsController.getLogs(req, res).catch(next) },
)

router.post('/:jobId/retry',
  validate({ params: jobParamSchema }),
  (req, res, next) => { adminJobsController.retry(req, res).catch(next) },
)

router.post('/:jobId/cancel',
  validate({ params: jobParamSchema }),
  (req, res, next) => { adminJobsController.cancel(req, res).catch(next) },
)

export default router

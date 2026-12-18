import { Router } from 'express'
import { internalAuthMiddleware } from '../../middleware/internal-auth.middleware.js'
import electionsInternalRouter from './elections.routes.js'

const router = Router()

router.use(internalAuthMiddleware)

router.use('/v1/elections', electionsInternalRouter)

export default router

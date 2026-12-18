import { Router } from 'express'
import { auditController } from '../controllers/audit.controller.js'
import { authMiddleware } from '../middleware/auth.middleware.js'

const router = Router()

router.get(
  '/my-elections',
  authMiddleware,
  (req, res, next) => { auditController.listAuditable(req, res).catch(next) },
)

export default router

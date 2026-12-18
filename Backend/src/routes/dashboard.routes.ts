import { Router } from 'express'
import { dashboardController } from '../controllers/dashboard.controller.js'
import { authMiddleware } from '../middleware/auth.middleware.js'

const router = Router()

router.get('/my-elections',
  authMiddleware,
  (req, res, next) => { dashboardController.myElections(req, res).catch(next) },
)

export default router

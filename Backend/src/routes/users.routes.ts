import { Router } from 'express'
import { z } from 'zod'
import { authMiddleware } from '../middleware/auth.middleware.js'
import { validate } from '../middleware/validate.middleware.js'
import { usersController } from '../controllers/users.controller.js'

const router = Router()

const searchUsersQuerySchema = z.object({
  q: z.string().trim().min(2, 'Search must contain at least 2 characters').max(255),
})

router.get('/search',
  authMiddleware,
  validate({ query: searchUsersQuerySchema }),
  (req, res, next) => { usersController.search(req, res).catch(next) },
)

export default router

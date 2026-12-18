import { Router } from 'express'
import { authController } from '../controllers/auth.controller.js'
import { authMiddleware } from '../middleware/auth.middleware.js'
import { validate } from '../middleware/validate.middleware.js'
import { authRateLimit, refreshRateLimit } from '../middleware/rate-limit.middleware.js'
import { z } from 'zod'

const router = Router()

// ──────────────────────────────────────────────────────────
// Validation schemas (hardened)
// ──────────────────────────────────────────────────────────

const registerSchema = z.object({
  email: z.string()
    .email('Invalid email format')
    .max(255, 'Email too long')
    .transform((v) => v.toLowerCase().trim()),
  password: z.string()
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password must be at most 128 characters'),
  name: z.string().max(255).optional(),
})

const loginSchema = z.object({
  email: z.string()
    .email('Invalid email format')
    .max(255)
    .transform((v) => v.toLowerCase().trim()),
  password: z.string()
    .min(1, 'Password is required')
    .max(128),
})

const refreshSchema = z.object({
  refreshToken: z.string().min(1, 'Refresh token is required'),
})

// ──────────────────────────────────────────────────────────
// Routes
// ──────────────────────────────────────────────────────────

router.get('/providers',
  (req, res, next) => { authController.providers(req, res).catch(next) },
)

router.post('/register',
  authRateLimit,
  validate({ body: registerSchema }),
  (req, res, next) => { authController.register(req, res).catch(next) },
)

router.post('/login',
  authRateLimit,
  validate({ body: loginSchema }),
  (req, res, next) => { authController.login(req, res).catch(next) },
)

router.post('/refresh',
  refreshRateLimit,
  validate({ body: refreshSchema }),
  (req, res, next) => { authController.refresh(req, res).catch(next) },
)

router.post('/logout',
  authMiddleware,
  (req, res, next) => { authController.logout(req, res).catch(next) },
)

router.get('/me',
  authMiddleware,
  (req, res, next) => { authController.me(req, res).catch(next) },
)

export default router

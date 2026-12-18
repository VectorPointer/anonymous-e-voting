import rateLimit, { ipKeyGenerator } from 'express-rate-limit'

export const authRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many requests, please try again later', code: 'RATE_LIMITED' },
  keyGenerator: (req) => ipKeyGenerator(req.ip ?? ''),
})

export const refreshRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many refresh attempts, please try again later', code: 'RATE_LIMITED' },
  keyGenerator: (req) => ipKeyGenerator(req.ip ?? ''),
})

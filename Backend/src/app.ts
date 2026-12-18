import path from 'node:path'
import express from 'express'
import helmet from 'helmet'
import { env } from './config/env.js'
import { corsMiddleware } from './middleware/cors.middleware.js'
import { errorHandler } from './middleware/error-handler.middleware.js'
import routes from './routes/index.js'
import internalRouter from './routes/internal/index.js'

const app = express()
const artifactsDir = env.ARTIFACTS_DIR
  ? path.resolve(env.ARTIFACTS_DIR)
  : path.resolve(process.cwd(), 'public-artifacts')

// ──────────────────────────────────────────────────────────
// Trust proxy (required for rate limiting behind reverse proxy)
// ──────────────────────────────────────────────────────────

app.set('trust proxy', env.TRUST_PROXY_HOPS)

// ──────────────────────────────────────────────────────────
// Security & parsing
// ──────────────────────────────────────────────────────────

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:'],
      connectSrc: ["'self'"],
      fontSrc: ["'self'"],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'"],
    },
  },
  crossOriginEmbedderPolicy: false,
}))
app.use(corsMiddleware)
app.use(express.json({ limit: `${env.CENSUS_MAX_SIZE_BYTES}b` }))

// ──────────────────────────────────────────────────────────
// Health check
// ──────────────────────────────────────────────────────────

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() })
})

// ──────────────────────────────────────────────────────────
// API routes
// ──────────────────────────────────────────────────────────

app.use('/artifacts', express.static(artifactsDir, {
  fallthrough: true,
  index: false,
}))
app.use('/api', routes)
app.use('/internal', internalRouter)

// ──────────────────────────────────────────────────────────
// Error handler (must be last)
// ──────────────────────────────────────────────────────────

app.use(errorHandler)

export { app }

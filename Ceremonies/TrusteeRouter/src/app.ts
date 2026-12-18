import cors from 'cors'
import express from 'express'
import type { Express } from 'express'
import { createHttpRouter, type RouterDependencies } from './http/routes.js'
import { createErrorHandler } from './http/error-handler.js'
import type { Logger } from './domain/logger.js'

export interface AppDependencies extends RouterDependencies {
  readonly logger: Logger
  readonly trustProxy: number
  readonly httpBodyLimit?: string
}

export function createApp(deps: AppDependencies): Express {
  const app = express()

  // When deployed behind a TLS-terminating reverse proxy, ROUTER_TRUST_PROXY_HOPS
  // declares how many hops to peel off X-Forwarded-For so allowedIps auth sees
  // the real trustee IP. Default 0 = no proxy.
  if (deps.trustProxy > 0) {
    app.set('trust proxy', deps.trustProxy)
  }
  app.disable('x-powered-by')

  app.use(cors())
  app.use(express.json({ limit: deps.httpBodyLimit ?? '2mb' }))

  app.get('/', (_req, res) => {
    res.send('TrusteeRouter is ready')
  })
  app.get('/health', (_req, res) => {
    res.status(200).json({
      status: 'ok',
      service: 'trustee-router',
      timestamp: new Date().toISOString(),
    })
  })

  app.use(createHttpRouter({ tally: deps.tally, adminAuth: deps.adminAuth }))

  app.use(createErrorHandler(deps.logger))

  return app
}

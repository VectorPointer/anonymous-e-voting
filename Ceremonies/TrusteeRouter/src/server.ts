import { createApp } from './app.js'
import { loadEnv } from './config/env.js'
import { TallySessionFactory } from './ceremonies/tally/tally-session-factory.js'
import { RouterError } from './domain/errors.js'
import { createConsoleLogger } from './domain/logger.js'
import { createAdminAuthMiddleware } from './http/admin-auth.js'
import { SessionStore } from './persistence/session-store.js'
import { BackendPublisher } from './services/backend-publisher.service.js'
import { PartialDecryptionCombiner } from './services/partial-decryption-combiner.service.js'
import { WsSessionRouter } from './transport/ws-session-router.js'

async function bootstrap(): Promise<void> {
  const env = loadEnv()
  const logger = createConsoleLogger('router')

  logger.info('starting trustee router', {
    httpPort: env.httpPort,
    wsPort: env.wsPort,
    dataDir: env.dataDir,
    hasBackend: env.backendBaseUrl !== null,
    adminAuth: env.adminApiKey !== null,
    trustProxyHops: env.trustProxy,
    wsHeartbeatMs: env.wsHeartbeatMs,
    wsMaxPayloadBytes: env.wsMaxPayloadBytes,
    wsAllowedOrigins: env.wsAllowedOrigins,
  })

  const sessionStore = new SessionStore(env.dataDir)
  const combiner = new PartialDecryptionCombiner()
  const backendPublisher = env.backendBaseUrl && env.internalApiKey
    ? new BackendPublisher(
      {
        baseUrl: env.backendBaseUrl,
        apiKey: env.internalApiKey,
        callerService: 'trustee-router',
      },
      createConsoleLogger('router:backend'),
    )
    : null

  const wsRouter = new WsSessionRouter(env.wsPort, createConsoleLogger('router:ws'), {
    heartbeatMs: env.wsHeartbeatMs,
    maxPayloadBytes: env.wsMaxPayloadBytes,
    allowedOrigins: env.wsAllowedOrigins,
    trustProxyHops: env.trustProxy,
  })
  await wsRouter.start()

  const tallyFactory = new TallySessionFactory({
    combiner,
    sessionStore,
    backendPublisher,
    logger: createConsoleLogger('router:tally'),
  })

  const adminAuth = createAdminAuthMiddleware(env.adminApiKey)

  const app = createApp({
    logger,
    trustProxy: env.trustProxy,
    adminAuth,
    tally: {
      factory: tallyFactory,
      wsRouter,
      logger: createConsoleLogger('router:tally-http'),
    },
  })

  const server = await new Promise<ReturnType<typeof app.listen>>((resolve, reject) => {
    const srv = app.listen(env.httpPort, () => {
      logger.info('http listening', { port: env.httpPort })
      resolve(srv)
    })
    srv.on('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'EADDRINUSE') {
        reject(new Error(
          `HTTP port ${env.httpPort} is already in use. ` +
          `Stop the previous process or run: ./dev.sh restart`,
        ))
        return
      }
      reject(error)
    })
  })

  const shutdown = async (signal: string): Promise<void> => {
    logger.info(`received ${signal}; shutting down`)
    server.close()
    await wsRouter.stop()
    process.exit(0)
  }

  process.on('SIGINT', () => { void shutdown('SIGINT') })
  process.on('SIGTERM', () => { void shutdown('SIGTERM') })
  process.on('unhandledRejection', (reason) => {
    logger.warn('unhandled rejection (ignored)', {
      reason: reason instanceof Error ? reason.message : String(reason),
    })
  })
}

void bootstrap().catch((error) => {
  if (error instanceof RouterError) {
    console.error(`[router] failed to start (${error.code}): ${error.publicMessage}`)
  } else {
    const message = error instanceof Error ? error.message : String(error)
    console.error(`[router] failed to start: ${message}`)
  }
  process.exit(1)
})

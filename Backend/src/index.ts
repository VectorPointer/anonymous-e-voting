import { app } from './app.js'
import { env } from './config/env.js'
import { logger } from './lib/logger.js'
import { seedExampleUserOnBoot, syncSchemaOnBoot } from './lib/dev-bootstrap.js'
import { loadPrebuiltCryptoCoreNodeModule } from './services/crypto/crypto-build.service.js'
import { startJobOrchestrator } from './services/jobs/index.js'

async function main() {
  try {
    await syncSchemaOnBoot()
    await seedExampleUserOnBoot()
    await loadPrebuiltCryptoCoreNodeModule()

    const port = env.PORT
    app.listen(port, () => {
      logger.info(`Backend ready on http://localhost:${port} (${env.NODE_ENV})`)
    })

    if (process.env.JOBS_DISABLED !== 'true') {
      await startJobOrchestrator()
    }
  } catch (error) {
    if (error instanceof Error) {
      logger.error('Failed to start backend', {
        message: error.message,
        stack: error.stack,
      })
    } else {
      logger.error('Failed to start backend', { error: String(error) })
    }
    process.exit(1)
  }
}

main()

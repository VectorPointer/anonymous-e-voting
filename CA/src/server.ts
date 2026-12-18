import { PORT } from './config.js'
import { initializeDatabase } from './database.js'
import { app } from './app.js'
import { logger } from './logger.js'

async function startServer(): Promise<void>
{
    try
    {
        await initializeDatabase()
        app.listen(PORT, () =>
        {
            logger.info({ port: PORT }, 'CA server started')
        })
    }
    catch (error)
    {
        logger.fatal({ err: error }, 'Failed to start CA server')
        process.exit(1)
    }
}

void startServer()

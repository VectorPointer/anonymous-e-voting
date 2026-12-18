import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import rateLimit from 'express-rate-limit'
import { ARTIFACTS_DIR, CENSUS_MAX_SIZE_BYTES, CORS_ALLOWED_ORIGINS } from './config.js'
import { pool } from './database.js'
import {
    electionCommitmentStatsHandler,
    freezeElectionCensusHandler,
    uploadElectionCensusHandler,
} from './controllers/admin-census.controller.js'
import {
    auditCensusSnapshotHandler,
    auditRegistrationsHandler,
    auditRosterHandler,
} from './controllers/audit.controller.js'
import {
    registerCommitmentHandler,
    requestRegistrationAccessHandler,
} from './controllers/registration.controller.js'
import { requireCaAdminToken } from './middleware/require-ca-upload-token.js'
import { logger } from './logger.js'

export const app = express()

app.set('trust proxy', 1)

const registrationRateLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { message: 'Too many registration attempts. Please try again later.' },
})

app.use(helmet({
    contentSecurityPolicy: false,
}))
app.use(cors({
    origin: CORS_ALLOWED_ORIGINS,
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
}))
app.use(express.json({ limit: `${CENSUS_MAX_SIZE_BYTES}b` }))
app.use('/artifacts', express.static(ARTIFACTS_DIR))

app.get('/', (_req, res) =>
{
    res.send('CA ready')
})

app.get('/health', async (_req, res) =>
{
    try
    {
        await pool.query('SELECT 1')
        res.json({ status: 'ok', timestamp: new Date().toISOString() })
    }
    catch
    {
        res.status(500).json({ status: 'error', message: 'Database unavailable' })
    }
})

app.post('/api/admin/elections/:portalElectionId/census', requireCaAdminToken, uploadElectionCensusHandler)
app.post('/api/admin/elections/:portalElectionId/freeze-census', requireCaAdminToken, freezeElectionCensusHandler)
app.get('/api/admin/elections/:portalElectionId/commitment-stats', requireCaAdminToken, electionCommitmentStatsHandler)
app.get('/api/admin/elections/:portalElectionId/audit/roster', requireCaAdminToken, auditRosterHandler)
app.get('/api/admin/elections/:portalElectionId/audit/registrations', requireCaAdminToken, auditRegistrationsHandler)
app.get('/api/admin/elections/:portalElectionId/audit/census', requireCaAdminToken, auditCensusSnapshotHandler)
app.post('/api/elections/:portalElectionId/registration-access', registrationRateLimiter, requestRegistrationAccessHandler)
app.post('/api/elections/:portalElectionId/register', registrationRateLimiter, registerCommitmentHandler)

app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const message = err instanceof Error ? err.message : String(err)
    logger.error({ err }, `unhandled error: ${message}`)
    res.status(500).json({ message: 'Internal server error' })
})

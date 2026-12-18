import { Router } from 'express'
import authRoutes from './auth.routes.js'
import electionsRoutes from './elections.routes.js'
import dashboardRoutes from './dashboard.routes.js'
import usersRoutes from './users.routes.js'
import adminJobsRoutes from './admin-jobs.routes.js'
import auditRoutes from './audit.routes.js'
import auditListingRoutes from './audit-listing.routes.js'

const router = Router()

router.use('/auth', authRoutes)
router.use('/users', usersRoutes)
router.use('/elections', electionsRoutes)
router.use('/elections/:id/audit', auditRoutes)
router.use('/audit', auditListingRoutes)
router.use('/dashboard', dashboardRoutes)
router.use('/admin/elections/:electionId/jobs', adminJobsRoutes)

export default router

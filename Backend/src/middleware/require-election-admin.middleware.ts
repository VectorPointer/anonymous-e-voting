import type { NextFunction, Response } from 'express'
import { NotFoundError } from '../lib/errors.js'
import { rolesService } from '../services/roles.service.js'
import type { AuthenticatedRequest } from './auth.middleware.js'

/**
 * Ensures the authenticated user has the ADMIN role on the election
 * identified by `req.params.electionId` (or `req.params.id`).
 *
 * Must run AFTER `authMiddleware`.
 */
export async function requireElectionAdmin(
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const raw = req.params.electionId ?? req.params.id
    const portalElectionId = Array.isArray(raw) ? raw[0] : raw
    if (!portalElectionId) throw new NotFoundError('Election')

    await rolesService.ensureAdminAccess(portalElectionId, req.userId)
    next()
  } catch (err) {
    next(err)
  }
}

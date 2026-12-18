import type { Request, Response, NextFunction } from 'express'
import { eq, and, inArray } from 'drizzle-orm'
import { db } from '../db/client.js'
import { elections, userElectionRoles } from '../db/schema/index.js'
import { ForbiddenError, NotFoundError } from '../lib/errors.js'
import type { AuthenticatedRequest } from './auth.middleware.js'

/**
 * Middleware that verifies the authenticated user has AUDITOR or ADMIN
 * role for the election specified by `:id` in the route params.
 * Must be placed after `authMiddleware`.
 */
export async function requireElectionAuditor(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const auth = req as AuthenticatedRequest
    const portalElectionId = String(req.params.id)

    const [election] = await db
      .select({ id: elections.id })
      .from(elections)
      .where(eq(elections.id, portalElectionId))
      .limit(1)

    if (!election) {
      throw new NotFoundError('Election')
    }

    const [role] = await db
      .select({ role: userElectionRoles.role })
      .from(userElectionRoles)
      .where(
        and(
          eq(userElectionRoles.userId, auth.userId),
          eq(userElectionRoles.portalElectionId, portalElectionId),
          inArray(userElectionRoles.role, ['AUDITOR', 'ADMIN']),
        ),
      )
      .limit(1)

    if (!role) {
      throw new ForbiddenError('You do not have auditor access to this election')
    }

    next()
  } catch (err) {
    next(err)
  }
}

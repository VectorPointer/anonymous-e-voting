import { eq, and } from 'drizzle-orm'
import { db } from '../db/client.js'
import { users, userElectionRoles, elections } from '../db/schema/index.js'
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../lib/errors.js'
import type { ElectionRole } from '../types/index.js'

class RolesService {
  async ensureAdminAccess(portalElectionId: string, userId: string) {
    await this.getElectionOrThrow(portalElectionId)
    await this.verifyAdmin(portalElectionId, userId)
  }

  /**
   * Add a role to a user for a specific election.
   * Only ADMIN of the election can do this.
   */
  async addRole(
    portalElectionId: string,
    adminUserId: string,
    targetUserId: string,
    role: ElectionRole,
  ) {
    const election = await this.getElectionOrThrow(portalElectionId)
    await this.verifyAdmin(portalElectionId, adminUserId)

    // Find target user
    const [targetUser] = await db
      .select({ id: users.id, email: users.email, name: users.name })
      .from(users)
      .where(eq(users.id, targetUserId))
      .limit(1)

    if (!targetUser) {
      throw new NotFoundError('ISEGO user')
    }

    // Check if role already exists
    const [existing] = await db
      .select()
      .from(userElectionRoles)
      .where(
        and(
          eq(userElectionRoles.userId, targetUser.id),
          eq(userElectionRoles.portalElectionId, portalElectionId),
          eq(userElectionRoles.role, role),
        ),
      )
      .limit(1)

    if (existing) {
      throw new ConflictError(`User already has ${role} role in this election`)
    }

    if (role === 'VOTER' && !['SETUP', 'REGISTRATION'].includes(election.state)) {
      throw new BadRequestError('Voters can only be assigned before voting starts')
    }

    // Add role
    const [entry] = await db
      .insert(userElectionRoles)
      .values({
        userId: targetUser.id,
        portalElectionId,
        role,
        isCreator: false,
      })
      .returning()

    return {
      userId: targetUser.id,
      email: targetUser.email,
      name: targetUser.name,
      role: entry.role,
      isCreator: entry.isCreator,
      hasVoted: entry.hasVoted,
      votedAt: entry.votedAt,
      voteReceiptHash: entry.voteReceiptHash,
      createdAt: entry.createdAt,
    }
  }

  /**
   * Remove a role from a user for a specific election.
   * Only ADMIN of the election can do this.
   * Cannot remove the creator's ADMIN role.
   */
  async removeRole(
    portalElectionId: string,
    adminUserId: string,
    targetUserId: string,
    role: ElectionRole,
  ) {
    const election = await this.getElectionOrThrow(portalElectionId)
    await this.verifyAdmin(portalElectionId, adminUserId)

    // Find the role entry
    const [entry] = await db
      .select()
      .from(userElectionRoles)
      .where(
        and(
          eq(userElectionRoles.userId, targetUserId),
          eq(userElectionRoles.portalElectionId, portalElectionId),
          eq(userElectionRoles.role, role),
        ),
      )
      .limit(1)

    if (!entry) {
      throw new NotFoundError('Role assignment')
    }

    // Cannot remove creator's ADMIN role
    if (entry.role === 'ADMIN' && entry.isCreator) {
      throw new BadRequestError('Cannot remove the creator\'s admin role')
    }

    if (entry.role === 'VOTER' && !['SETUP', 'REGISTRATION'].includes(election.state)) {
      throw new BadRequestError('Voters cannot be removed after voting has started')
    }

    if (entry.role === 'VOTER' && entry.hasVoted) {
      throw new BadRequestError('Cannot remove a voter after vote participation has been linked')
    }

    await db
      .delete(userElectionRoles)
      .where(eq(userElectionRoles.id, entry.id))
  }

  /**
   * Get all users with a specific role for an election.
   */
  async getUsersByRole(portalElectionId: string, adminUserId: string, role: ElectionRole) {
    await this.getElectionOrThrow(portalElectionId)
    await this.verifyAdmin(portalElectionId, adminUserId)

    const results = await db
      .select({
        userId: userElectionRoles.userId,
        email: users.email,
        name: users.name,
        role: userElectionRoles.role,
        isCreator: userElectionRoles.isCreator,
        hasVoted: userElectionRoles.hasVoted,
        votedAt: userElectionRoles.votedAt,
        voteReceiptHash: userElectionRoles.voteReceiptHash,
        createdAt: userElectionRoles.createdAt,
      })
      .from(userElectionRoles)
      .innerJoin(users, eq(userElectionRoles.userId, users.id))
      .where(
        and(
          eq(userElectionRoles.portalElectionId, portalElectionId),
          eq(userElectionRoles.role, role),
        ),
      )

    return results
  }

  /**
   * Link a voter's participation to their Isego account.
   * Called by an authenticated voter after voting.
   */
  async linkVoterParticipation(
    portalElectionId: string,
    userId: string,
    receiptHash?: string,
  ) {
    const election = await this.getElectionOrThrow(portalElectionId)
    if (!['VOTING', 'TALLYING', 'CLOSED'].includes(election.state)) {
      throw new BadRequestError('Vote participation can only be linked after voting has started')
    }

    const [existing] = await db
      .select()
      .from(userElectionRoles)
      .where(
        and(
          eq(userElectionRoles.userId, userId),
          eq(userElectionRoles.portalElectionId, portalElectionId),
          eq(userElectionRoles.role, 'VOTER'),
        ),
      )
      .limit(1)

    if (!existing) {
      throw new ForbiddenError('You are not registered as a voter for this election')
    }

    await db
      .update(userElectionRoles)
      .set({
        hasVoted: true,
        votedAt: new Date(),
        voteReceiptHash: receiptHash ?? null,
      })
      .where(eq(userElectionRoles.id, existing.id))
  }

  // ──────────────────────────────────────────────────────────
  // Helpers
  // ──────────────────────────────────────────────────────────

  private async getElectionOrThrow(portalElectionId: string) {
    const [election] = await db
      .select({ id: elections.id, state: elections.state })
      .from(elections)
      .where(eq(elections.id, portalElectionId))
      .limit(1)

    if (!election) {
      throw new NotFoundError('Election')
    }

    return election
  }

  private async verifyAdmin(portalElectionId: string, userId: string) {
    const [role] = await db
      .select()
      .from(userElectionRoles)
      .where(
        and(
          eq(userElectionRoles.userId, userId),
          eq(userElectionRoles.portalElectionId, portalElectionId),
          eq(userElectionRoles.role, 'ADMIN'),
        ),
      )
      .limit(1)

    if (!role) {
      throw new ForbiddenError('You are not an admin of this election')
    }
  }
}

export const rolesService = new RolesService()

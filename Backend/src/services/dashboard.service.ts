import { and, eq, isNull } from 'drizzle-orm'
import { db } from '../db/client.js'
import { elections, userElectionRoles } from '../db/schema/index.js'
import type {
  DashboardResponse,
  AdminElectionSummary,
  VoterElectionSummary,
  AuditorElectionSummary,
  ElectionState,
  ElectionTier,
} from '../types/index.js'

class DashboardService {
  async getMyElections(userId: string): Promise<DashboardResponse> {
    // Get all role entries for this user
    const roleEntries = await db
      .select({
        // Role fields
        role: userElectionRoles.role,
        isCreator: userElectionRoles.isCreator,
        hasVoted: userElectionRoles.hasVoted,
        votedAt: userElectionRoles.votedAt,
        // Election fields
        portalElectionId: elections.id,
        title: elections.title,
        description: elections.description,
        state: elections.state,
        tier: elections.tier,
        options: elections.options,
        openTime: elections.openTime,
        closeTime: elections.closeTime,
        votesCount: elections.votesCount,
        rosterCount: elections.rosterCount,
        registeredVotersCount: elections.registeredVotersCount,
        results: elections.results,
        paymentStatus: elections.paymentStatus,
        createdAt: elections.createdAt,
      })
      .from(userElectionRoles)
      .innerJoin(elections, eq(userElectionRoles.portalElectionId, elections.id))
      .where(and(
        eq(userElectionRoles.userId, userId),
        isNull(elections.archivedAt),
      ))

    const asAdmin: AdminElectionSummary[] = []
    const asVoter: VoterElectionSummary[] = []
    const asAuditor: AuditorElectionSummary[] = []

    for (const entry of roleEntries) {
      const base = {
        portalElectionId: entry.portalElectionId,
        title: entry.title,
        description: entry.description,
        state: entry.state as ElectionState,
        tier: entry.tier as ElectionTier,
        options: entry.options as string[],
        openTime: entry.openTime.toISOString(),
        closeTime: entry.closeTime.toISOString(),
        votesCount: entry.votesCount,
        rosterCount: entry.rosterCount,
        registeredVotersCount: entry.registeredVotersCount,
        createdAt: entry.createdAt.toISOString(),
      }

      switch (entry.role) {
        case 'ADMIN':
          asAdmin.push({
            ...base,
            isCreator: entry.isCreator ?? false,
            paymentStatus: entry.paymentStatus,
          })
          break

        case 'VOTER':
          asVoter.push({
            ...base,
            hasVoted: entry.hasVoted ?? false,
            votedAt: entry.votedAt?.toISOString() ?? null,
            results: entry.state === 'CLOSED' ? (entry.results as Record<string, number> | null) : null,
          })
          break

        case 'AUDITOR':
          asAuditor.push({
            ...base,
            results: entry.state === 'CLOSED' ? (entry.results as Record<string, number> | null) : null,
          })
          break
      }
    }

    return { asAdmin, asVoter, asAuditor }
  }
}

export const dashboardService = new DashboardService()

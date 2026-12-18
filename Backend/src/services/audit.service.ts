import { and, eq, isNull } from 'drizzle-orm'
import { sha256Hex, stableStringify } from '../../../Shared/crypto/canonical-json.js'
import { db } from '../db/client.js'
import { elections, userElectionRoles } from '../db/schema/index.js'
import { env } from '../config/env.js'
import { caAuditClientService } from './ca/ca-audit-client.service.js'
import { caUploadTokenService } from './ca-upload-token.service.js'
import { chainLogService } from './chain-log.service.js'
import { computeEffectiveState } from './elections/effective-state.service.js'
import { electionsService } from './elections.service.js'
import { BadRequestError } from '../lib/errors.js'
import type {
  AuditableElectionSummary,
  AuditableElectionsResponse,
  AuditBundle,
  AuditCensus,
  AuditChain,
  AuditChainLog,
  AuditOverview,
  AuditRegistrations,
  AuditRoster,
  AuditTally,
  ElectionArtifactsConfig,
  ElectionState,
} from '../types/index.js'

interface AuditCallerContext {
  userId: string
  userEmail: string
}

class AuditService {
  async getOverview(portalElectionId: string): Promise<AuditOverview> {
    const election = await electionsService.getById(portalElectionId)
    return { election }
  }

  async getRoster(portalElectionId: string, caller: AuditCallerContext): Promise<AuditRoster> {
    const accessToken = this.issueAccessToken(portalElectionId, caller)
    const { roster } = await caAuditClientService.getRoster(portalElectionId, accessToken)
    const registeredCount = roster.filter((entry) => entry.used).length

    return {
      portalElectionId,
      roster,
      totalCount: roster.length,
      registeredCount,
      pendingCount: roster.length - registeredCount,
    }
  }

  async getRegistrations(portalElectionId: string, caller: AuditCallerContext): Promise<AuditRegistrations> {
    const accessToken = this.issueAccessToken(portalElectionId, caller)
    const { roster, commitments } = await caAuditClientService.getRegistrations(portalElectionId, accessToken)

    return {
      portalElectionId,
      roster,
      commitments,
      totalRoster: roster.length,
      totalCommitments: commitments.length,
    }
  }

  async getCensus(portalElectionId: string, caller: AuditCallerContext): Promise<AuditCensus> {
    const election = await electionsService.getById(portalElectionId)
    const onChainSnapshotHash = election.snapshotHash ?? null

    const accessToken = this.issueAccessToken(portalElectionId, caller)
    const snapshot = await caAuditClientService.getCensusSnapshot(portalElectionId, accessToken)
    const snapshotHash = snapshot ? sha256Hex(stableStringify(snapshot)) : null
    const hashesMatch = snapshotHash && onChainSnapshotHash
      ? snapshotHash === onChainSnapshotHash
      : null

    return {
      portalElectionId,
      snapshot,
      snapshotHash,
      onChainSnapshotHash,
      hashesMatch,
    }
  }

  async getChain(portalElectionId: string): Promise<AuditChain> {
    const election = await electionsService.getById(portalElectionId)
    const artifacts = election.artifactsConfig

    return {
      portalElectionId,
      chainId: election.onChainState?.chainId ?? '',
      electionContract: election.onChainState?.electionContract ?? null,
      verifierContract: election.onChainState?.verifierContract ?? null,
      relayerUrl: artifacts?.relayerUrl ?? null,
      merkleRoot: election.merkleRoot ?? null,
      snapshotHash: election.snapshotHash ?? null,
      tallyPublicKey: artifacts?.tallyPublicKey ?? null,
      voteKeysBundleHash: artifacts?.voteKeysBundleHash ?? null,
      voteKeysBundleUrl: artifacts?.voteKeysBundleUrl ?? null,
      cryptoCoreJsHash: artifacts?.cryptoCore.jsHash ?? null,
      cryptoCoreWasmHash: artifacts?.cryptoCore.wasmHash ?? null,
      bundleVersion: artifacts?.bundleVersion ?? null,
      specId: artifacts?.specId ?? null,
      specVersion: artifacts?.specVersion ?? null,
      candidateCount: artifacts?.candidateCount ?? null,
      merkleTreeDepth: artifacts?.merkleTreeDepth ?? null,
      votesCount: election.votesCount,
    }
  }

  async getTally(portalElectionId: string): Promise<AuditTally> {
    const election = await electionsService.getById(portalElectionId)

    return {
      portalElectionId,
      state: election.state,
      results: election.results ?? null,
      options: election.options as string[],
      votesCount: election.votesCount,
      dkgStatus: election.dkgStatus,
    }
  }

  async getChainLog(portalElectionId: string): Promise<AuditChainLog> {
    return chainLogService.getChainLog(portalElectionId)
  }

  async getBundle(portalElectionId: string, caller: AuditCallerContext): Promise<AuditBundle> {
    const [overview, roster, registrations, census, tally, chain, chainLog] = await Promise.all([
      this.getOverview(portalElectionId),
      this.getRoster(portalElectionId, caller),
      this.getRegistrations(portalElectionId, caller),
      this.getCensus(portalElectionId, caller),
      this.getTally(portalElectionId),
      this.getChain(portalElectionId),
      this.getChainLog(portalElectionId).catch((error) => {
        if (error instanceof BadRequestError) return null
        throw error
      }),
    ])

    return { overview, roster, registrations, census, tally, chain, chainLog }
  }

  async listAuditable(userId: string): Promise<AuditableElectionsResponse> {
    const rows = await db
      .select({
        id: elections.id,
        title: elections.title,
        state: elections.state,
        openTime: elections.openTime,
        closeTime: elections.closeTime,
        artifactsConfig: elections.artifactsConfig,
        merkleRoot: elections.merkleRoot,
        snapshotHash: elections.snapshotHash,
        onChainState: elections.onChainState,
        role: userElectionRoles.role,
      })
      .from(userElectionRoles)
      .innerJoin(elections, eq(userElectionRoles.portalElectionId, elections.id))
      .where(and(
        eq(userElectionRoles.userId, userId),
        eq(userElectionRoles.role, 'AUDITOR'),
        isNull(elections.archivedAt),
      ))

    const summaries = await Promise.all(rows.map(async (row) => {
      const state = row.state as ElectionState
      const artifacts = row.artifactsConfig as ElectionArtifactsConfig | null
      const onChainState = row.onChainState
      const publicRpcUrl = artifacts?.rpcUrl ?? env.BESU_PUBLIC_RPC_URL ?? env.BESU_RPC_URL
      const { effectiveState } = await computeEffectiveState({
        state,
        openTime: row.openTime,
        closeTime: row.closeTime,
      })
      const summary: AuditableElectionSummary = {
        portalElectionId: row.id,
        title: row.title,
        state,
        effectiveState,
        openTime: row.openTime.toISOString(),
        closeTime: row.closeTime.toISOString(),
        chainId: onChainState?.chainId ?? null,
        electionContract: normalizeAuditContractRef(onChainState?.electionContract),
        verifierContract: normalizeAuditContractRef(onChainState?.verifierContract),
        relayerUrl: artifacts?.relayerUrl ?? null,
        rpcUrl: publicRpcUrl,
        role: 'AUDITOR',
      }
      return summary
    }))

    return { elections: summaries }
  }

  private issueAccessToken(portalElectionId: string, caller: AuditCallerContext): string {
    return caUploadTokenService.issue(portalElectionId, caller.userId, caller.userEmail).accessToken
  }
}

function normalizeAuditContractRef(value: string | null | undefined): string | null {
  if (!value || value === 'unconfigured') {
    return null
  }

  return value
}

export const auditService = new AuditService()

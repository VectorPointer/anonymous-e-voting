import { and, eq, isNull, sql } from 'drizzle-orm'
import { getAddress } from 'ethers'
import { env } from '../config/env.js'
import { db } from '../db/client.js'
import { elections, userElectionRoles } from '../db/schema/index.js'
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../lib/errors.js'
import { logger } from '../lib/logger.js'
import { STATE_TRANSITIONS } from '../types/index.js'
import { canReusePreparedArtifacts, electionCryptoService, publishedArtifactsExistOnDisk } from './crypto/election-crypto.service.js'
import { caUploadTokenService } from './ca-upload-token.service.js'
import { rolesService } from './roles.service.js'
import { buildElectionPublicBundle, serializeElectionRecord } from './elections/election-public.js'
import { censusFreezeCoordinator } from './elections/census-freeze.service.js'
import { fetchLiveCounters } from './elections/live-counters.service.js'
import { verifyCensusSnapshotAnchor } from './elections/snapshot-anchor.service.js'
import { stableStringify } from '../../../Shared/crypto/canonical-json.js'
import {
  deriveProtocolElectionId,
  hasObjectShape,
  normalizeImportedTallyResult,
  normalizeOptions,
  normalizeReadyArtifactsConfig,
  normalizeStoredResults,
  normalizeVoterAccessConfig,
} from './elections/election-normalization.js'
import { assertReadyForRegistration, assertReadyForVoting } from './elections/election-state-guards.js'
import { buildCensusSnapshotStatus } from '../../../Shared/crypto/election-lifecycle.js'
import { normalizeHex } from '../../../Shared/crypto/hex.js'
import { buildTrusteePublicArtifact, DKG_SPEC_VERSION } from '../../../Shared/crypto/dkg-contracts.js'
import {
  FIXED_MERKLE_TREE_DEPTH,
  FIXED_VOTES_PER_VOTER,
  MAX_CANDIDATES,
} from '../../../Shared/crypto/protocol.js'
import type { TrusteePublicArtifact } from '../../../Shared/crypto/dkg-contracts.js'
import type { InternalElectionDeploymentConfig } from '../../../Shared/internal-api/contracts.js'
import type {
  CensusSnapshotAnchor,
  ElectionDeploymentInfo,
  ElectionArtifactsConfig,
  ElectionPublicBundle,
  ReadyElectionArtifactsConfig,
  ElectionResponse,
  ElectionState,
  ElectionTier,
  OnChainElectionState,
  VoterAccessConfig,
} from '../types/index.js'

interface CreateElectionInput {
  title: string
  description?: string
  options: string[]
  openTime: Date
  closeTime: Date
  tier: ElectionTier
  trusteesConfig?: unknown
  voterAccessConfig?: VoterAccessConfig
}

interface UpdateElectionInput {
  title?: string
  description?: string
  options?: string[]
  openTime?: Date
  closeTime?: Date
  voterAccessConfig?: VoterAccessConfig
}

interface DkgPublicArtifactInput {
  specVersion: string
  protocolElectionId: string
  tallyPublicKey: string
  threshold: number
  trusteeCount: number
  ceremonyId: string
  trustees: TrusteePublicArtifact['trustees']
  commitments: TrusteePublicArtifact['commitments']
  transcriptHash: string | null
  completedAt: string
  artifactHash: string
}

interface ImportedTallyResultInput {
  specVersion: string
  protocolElectionId: string
  tallyId: string
  candidateCount: number
  votes: Array<number | string>
  threshold: number
  requiredTrustees: number
  participatingTrustees: number
  completedAt: string
  resultHash: string
}

interface ElectionRecord extends Omit<typeof elections.$inferSelect, 'options' | 'results' | 'artifactsConfig' | 'voterAccessConfig'> {
  options: string[]
  results: Record<string, number> | null
  artifactsConfig: ElectionArtifactsConfig | null
  onChainState: OnChainElectionState | null
  voterAccessConfig: VoterAccessConfig
}

interface RecordLookupOptions {
  includeArchived?: boolean
}

interface StoredDkgArtifact extends TrusteePublicArtifact {
  importedAt: string
}

function normalizeOptionalHex(value: string | null | undefined, label: string): string | null {
  if (!value) {
    return null
  }

  return normalizeHex(value, label)
}

function tallyPublicKeysMatch(current: string | null | undefined, expected: string | null | undefined): boolean {
  const normalizedExpected = normalizeOptionalHex(expected, 'expected tallyPublicKey')
  if (!normalizedExpected) {
    return true
  }

  const normalizedCurrent = normalizeOptionalHex(current, 'current tallyPublicKey')
  return normalizedCurrent === normalizedExpected
}

function trusteesConfigObject(value: unknown): Record<string, unknown> {
  return hasObjectShape(value) ? { ...value } : {}
}

function readStoredDkgArtifact(value: unknown): StoredDkgArtifact | null {
  if (!hasObjectShape(value) || !hasObjectShape(value.dkg)) {
    return null
  }

  const dkg = value.dkg
  return typeof dkg.tallyPublicKey === 'string' ? dkg as unknown as StoredDkgArtifact : null
}

function normalizeImportedDkgArtifact(input: DkgPublicArtifactInput): StoredDkgArtifact {
  const trustees = input.trustees.map((trustee, index) => ({
    trusteeId: trustee.trusteeId.trim(),
    trusteeIndex: trustee.trusteeIndex,
    operationalPublicKey: normalizeHex(trustee.operationalPublicKey, `trustees[${index}].operationalPublicKey`),
  }))

  const commitments = input.commitments.map((commitment, commitmentIndex) => ({
    trusteeId: commitment.trusteeId.trim(),
    trusteeIndex: commitment.trusteeIndex,
    values: commitment.values.map((value, valueIndex) => (
      normalizeHex(value, `commitments[${commitmentIndex}].values[${valueIndex}]`)
    )),
  }))

  return {
    specVersion: input.specVersion,
    protocolElectionId: input.protocolElectionId,
    ceremonyId: input.ceremonyId,
    threshold: input.threshold,
    trusteeCount: input.trusteeCount,
    trustees,
    commitments,
    tallyPublicKey: normalizeHex(input.tallyPublicKey, 'tallyPublicKey'),
    transcriptHash: normalizeOptionalHex(input.transcriptHash, 'transcriptHash'),
    completedAt: input.completedAt,
    artifactHash: normalizeHex(input.artifactHash, 'artifactHash'),
    importedAt: new Date().toISOString(),
  }
}

function mapRowToElectionRecord(election: typeof elections.$inferSelect): ElectionRecord {
  return {
    ...election,
    options: election.options as string[],
    results: (election.results as Record<string, number> | null) ?? null,
    artifactsConfig: (election.artifactsConfig as ElectionArtifactsConfig | null) ?? null,
    onChainState: (election.onChainState as OnChainElectionState | null) ?? null,
    voterAccessConfig: (election.voterAccessConfig as VoterAccessConfig | null) ?? { mode: 'csv-upload' },
  }
}

function normalizeAddress(value: string, label: string): string {
  try {
    return getAddress(value)
  } catch {
    throw new BadRequestError(`${label} must be a valid Ethereum address`)
  }
}

function normalizeChainId(value: string): string {
  const trimmed = value.trim()
  if (!/^\d+$/.test(trimmed) || BigInt(trimmed) < 1n) {
    throw new BadRequestError('chainId must be a positive decimal numeric string')
  }
  return BigInt(trimmed).toString(10)
}

function canonicalOnChainState(value: OnChainElectionState) {
  return {
    chainRef: value.chainRef,
    chainId: value.chainId,
    electionContract: value.electionContract,
    verifierContract: value.verifierContract,
    snapshotAnchor: value.snapshotAnchor,
    deployment: {
      blockNumber: value.deployment.blockNumber,
      blockHash: value.deployment.blockHash,
      txHash: value.deployment.txHash,
    },
  }
}

function onChainStateCanonicalEquals(a: OnChainElectionState, b: OnChainElectionState): boolean {
  return stableStringify(canonicalOnChainState(a)) === stableStringify(canonicalOnChainState(b))
}

function assertDkgArtifactIntegrity(protocolElectionId: string, artifact: StoredDkgArtifact): void {
  if (artifact.specVersion !== DKG_SPEC_VERSION) {
    throw new BadRequestError('Unsupported DKG artifact specVersion')
  }
  if (artifact.protocolElectionId !== protocolElectionId) {
    throw new BadRequestError('DKG artifact protocolElectionId does not match the target election')
  }
  if (artifact.trustees.length !== artifact.trusteeCount) {
    throw new BadRequestError('DKG artifact trustees length must match trusteeCount')
  }
  if (artifact.commitments.length !== artifact.trusteeCount) {
    throw new BadRequestError('DKG artifact commitments length must match trusteeCount')
  }

  const trusteeIds = new Set<string>()
  const trusteeIndexes = new Set<number>()
  for (const trustee of artifact.trustees) {
    if (trusteeIds.has(trustee.trusteeId)) {
      throw new BadRequestError(`Duplicate trusteeId in DKG artifact: ${trustee.trusteeId}`)
    }
    if (trusteeIndexes.has(trustee.trusteeIndex)) {
      throw new BadRequestError(`Duplicate trusteeIndex in DKG artifact: ${trustee.trusteeIndex}`)
    }

    trusteeIds.add(trustee.trusteeId)
    trusteeIndexes.add(trustee.trusteeIndex)
  }

  for (const commitment of artifact.commitments) {
    if (!trusteeIds.has(commitment.trusteeId)) {
      throw new BadRequestError(`Commitment references unknown trusteeId ${commitment.trusteeId}`)
    }
    if (commitment.values.length !== artifact.threshold) {
      throw new BadRequestError(`Commitment for trustee ${commitment.trusteeId} must contain exactly threshold entries`)
    }
  }

  const rebuiltArtifact = buildTrusteePublicArtifact({
    specVersion: artifact.specVersion,
    protocolElectionId: artifact.protocolElectionId,
    ceremonyId: artifact.ceremonyId,
    threshold: artifact.threshold,
    trusteeCount: artifact.trusteeCount,
    trustees: artifact.trustees,
    commitments: artifact.commitments,
    tallyPublicKey: artifact.tallyPublicKey,
    transcriptHash: artifact.transcriptHash,
    completedAt: artifact.completedAt,
  })

  if (rebuiltArtifact.artifactHash !== artifact.artifactHash) {
    throw new BadRequestError('DKG artifactHash does not match the canonical artifact contents')
  }
}

class ElectionsService {
  private readonly artifactBuildJobs = new Map<string, Promise<void>>()
  private readonly artifactRebuildRequests = new Set<string>()

  private async ensureCreatorAccess(
    portalElectionId: string,
    userId: string,
    actionLabel: 'archive' | 'delete',
  ): Promise<void> {
    const [role] = await db
      .select()
      .from(userElectionRoles)
      .where(
        and(
          eq(userElectionRoles.userId, userId),
          eq(userElectionRoles.portalElectionId, portalElectionId),
          eq(userElectionRoles.role, 'ADMIN'),
          eq(userElectionRoles.isCreator, true),
        ),
      )
      .limit(1)

    if (!role) {
      throw new ForbiddenError(`Only the election creator can ${actionLabel} it`)
    }
  }

  async create(userId: string, input: CreateElectionInput): Promise<ElectionResponse> {
    const normalizedOptions = normalizeOptions(input.options)
    const normalizedVoterAccessConfig = normalizeVoterAccessConfig()

    if (input.openTime >= input.closeTime) {
      throw new BadRequestError('Open time must be before close time')
    }

    const paymentStatus = input.tier === 'premium' ? 'pending' : null
    const portalElectionId = crypto.randomUUID()

    const [election] = await db
      .insert(elections)
      .values({
        id: portalElectionId,
        title: input.title.trim(),
        description: input.description?.trim() || null,
        options: normalizedOptions,
        openTime: input.openTime,
        closeTime: input.closeTime,
        tier: input.tier,
        paymentStatus,
        trusteesConfig: input.trusteesConfig ?? null,
        artifactsConfig: null,
        voterAccessConfig: normalizedVoterAccessConfig,
      })
      .returning()

    await db.insert(userElectionRoles).values({
      userId,
      portalElectionId: election.id,
      role: 'ADMIN',
      isCreator: true,
    })

    return this.queueArtifactSynchronization(election.id)
  }

  async getById(portalElectionId: string): Promise<ElectionResponse> {
    return serializeElectionRecord(await this.getRecordById(portalElectionId))
  }

  /**
   * Same as `getById` but overrides DB-backed counters with live values
   * queried from the Relayer (on-chain) and the CA (commitments). Intended
   * for admin/voter-facing reads where stale numbers are confusing. DB
   * values are kept as fallback when an upstream is unavailable.
   */
  async getByIdWithLiveCounters(
    portalElectionId: string,
    adminUserId?: string,
    adminEmail?: string,
  ): Promise<ElectionResponse> {
    const record = await this.getRecordById(portalElectionId)
    const serialized = await serializeElectionRecord(record)

    const caAccessToken = adminUserId && adminEmail
      ? caUploadTokenService.issue(record.id, adminUserId, adminEmail).accessToken
      : null

    const live = await fetchLiveCounters({
      portalElectionId: record.id,
      caAccessToken,
    })

    return {
      ...serialized,
      votesCount: live.votesCount ?? serialized.votesCount,
      registeredVotersCount: live.registeredVotersCount ?? serialized.registeredVotersCount,
    }
  }

  async update(portalElectionId: string, userId: string, input: UpdateElectionInput): Promise<ElectionResponse> {
    const election = await this.getRecordById(portalElectionId)
    await rolesService.ensureAdminAccess(portalElectionId, userId)

    if (election.state !== 'SETUP') {
      throw new BadRequestError('Election can only be updated in SETUP state')
    }

    const openTime = input.openTime ?? election.openTime
    const closeTime = input.closeTime ?? election.closeTime
    if (openTime >= closeTime) {
      throw new BadRequestError('Open time must be before close time')
    }

    const normalizedOptions = input.options ? normalizeOptions(input.options) : undefined
    const normalizedVoterAccessConfig =
      input.voterAccessConfig !== undefined
        ? normalizeVoterAccessConfig()
        : undefined

    await db
      .update(elections)
      .set({
        ...(input.title && { title: input.title.trim() }),
        ...(input.description !== undefined && { description: input.description?.trim() || null }),
        ...(normalizedOptions && { options: normalizedOptions }),
        ...(input.openTime && { openTime: input.openTime }),
        ...(input.closeTime && { closeTime: input.closeTime }),
        ...(normalizedVoterAccessConfig && { voterAccessConfig: normalizedVoterAccessConfig }),
        updatedAt: new Date(),
      })
      .where(eq(elections.id, portalElectionId))

    return this.queueArtifactSynchronization(portalElectionId)
  }

  async delete(portalElectionId: string, userId: string): Promise<void> {
    const election = await this.getRecordById(portalElectionId, { includeArchived: true })
    await this.ensureCreatorAccess(portalElectionId, userId, 'delete')

    if (election.state !== 'SETUP') {
      throw new BadRequestError('Only elections in SETUP state can be deleted')
    }

    await db.delete(elections).where(eq(elections.id, portalElectionId))
  }

  async archive(portalElectionId: string, userId: string): Promise<void> {
    const election = await this.getRecordById(portalElectionId, { includeArchived: true })
    await this.ensureCreatorAccess(portalElectionId, userId, 'archive')

    if (election.archivedAt) {
      return
    }

    await db
      .update(elections)
      .set({
        archivedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(and(
        eq(elections.id, portalElectionId),
        isNull(elections.archivedAt),
      ))
  }

  async transitionState(
    portalElectionId: string,
    userId: string,
    targetState: ElectionState,
  ): Promise<ElectionResponse> {
    const election = await this.getRecordById(portalElectionId)
    await rolesService.ensureAdminAccess(portalElectionId, userId)

    const currentState = election.state as ElectionState
    const validTransitions = STATE_TRANSITIONS[currentState]

    if (!validTransitions.includes(targetState)) {
      throw new BadRequestError(
        `Cannot transition from ${currentState} to ${targetState}. `
        + `Valid transitions: ${validTransitions.join(', ') || 'none'}`,
      )
    }

    const updated = await db
      .update(elections)
      .set({
        state: targetState,
        updatedAt: new Date(),
      })
      .where(and(
        eq(elections.id, portalElectionId),
        eq(elections.state, currentState),
      ))
      .returning({ id: elections.id })

    if (updated.length === 0) {
      throw new ConflictError(
        `Election state changed concurrently (expected ${currentState}). Please refresh and retry.`,
      )
    }

    return this.getById(portalElectionId)
  }

  async openRegistration(portalElectionId: string, userId: string): Promise<ElectionResponse> {
    await rolesService.ensureAdminAccess(portalElectionId, userId)
    const election = await this.synchronizeArtifacts(portalElectionId)
    assertReadyForRegistration(election)
    return this.transitionState(portalElectionId, userId, 'REGISTRATION')
  }

  async open(portalElectionId: string, userId: string, userEmail: string): Promise<ElectionResponse> {
    await rolesService.ensureAdminAccess(portalElectionId, userId)
    let election = await this.getRecordById(portalElectionId)

    if (election.state === 'REGISTRATION' && !election.merkleRoot) {
      await this.freezeCensus(portalElectionId, userId, userEmail)
      election = await this.getRecordById(portalElectionId)
    }

    if (election.state === 'VOTING') {
      return await serializeElectionRecord(election)
    }

    election = (await this.loadValidatedReadyArtifacts(portalElectionId)).election

    assertReadyForVoting({
      options: election.options,
      rosterCount: election.rosterCount,
      registeredVotersCount: election.registeredVotersCount,
      artifactsConfig: election.artifactsConfig,
      dkgImported: !!readStoredDkgArtifact(election.trusteesConfig),
      onChainState: election.onChainState,
      merkleRoot: election.merkleRoot,
      snapshotHash: election.snapshotHash,
      censusSnapshotStatus: buildCensusSnapshotStatus({
        merkleRoot: election.merkleRoot,
        snapshotHash: election.snapshotHash,
        onChainState: election.onChainState,
      }),
    })

    return this.transitionState(portalElectionId, userId, 'VOTING')
  }

  async close(portalElectionId: string, userId: string): Promise<ElectionResponse> {
    await rolesService.ensureAdminAccess(portalElectionId, userId)
    return this.transitionState(portalElectionId, userId, 'TALLYING')
  }

  async freezeCensus(portalElectionId: string, userId: string, userEmail: string): Promise<ElectionResponse> {
    const election = await this.getRecordById(portalElectionId)
    await rolesService.ensureAdminAccess(portalElectionId, userId)

    if (election.state !== 'REGISTRATION') {
      throw new BadRequestError('Census can only be frozen during REGISTRATION state')
    }

    if (election.merkleRoot && election.snapshotHash) {
      return serializeElectionRecord(election)
    }

    const { artifactsConfig } = await this.loadValidatedReadyArtifacts(portalElectionId)

    const verified = await censusFreezeCoordinator.freeze({
      portalElectionId,
      merkleTreeDepth: artifactsConfig.merkleTreeDepth,
      adminUserId: userId,
      adminEmail: userEmail,
    })

    logger.info('Census frozen and verified', {
      portalElectionId,
      commitmentCount: verified.commitmentCount,
      merkleRoot: verified.merkleRoot,
      snapshotHash: verified.snapshotHash,
      signatureVerified: verified.signatureVerified,
    })

    const frozen = await db
      .update(elections)
      .set({
        merkleRoot: verified.merkleRoot,
        snapshotHash: verified.snapshotHash,
        snapshotSignature: verified.snapshotSignature,
        registeredVotersCount: verified.commitmentCount,
        updatedAt: new Date(),
      })
      .where(and(
        eq(elections.id, portalElectionId),
        isNull(elections.merkleRoot),
      ))
      .returning({ id: elections.id })

    if (frozen.length === 0) {
      // Another concurrent request already froze it; return the current state
      return serializeElectionRecord(await this.getRecordById(portalElectionId))
    }

    return serializeElectionRecord(await this.getRecordById(portalElectionId))
  }

  async getState(portalElectionId: string) {
    const election = await this.getRecordById(portalElectionId)
    return {
      state: election.state,
      rosterCount: election.rosterCount,
      registeredVotersCount: election.registeredVotersCount,
      votesCount: election.votesCount,
      merkleRoot: election.merkleRoot,
      snapshotHash: election.snapshotHash,
    }
  }

  private async getPublicBundle(portalElectionId: string): Promise<ElectionPublicBundle> {
    const { election, artifactsConfig } = await this.loadValidatedReadyArtifacts(portalElectionId)
    if (!election.onChainState) {
      throw new BadRequestError(
        'Election is not deployed on-chain yet. Deploy and import the voting contracts before requesting the public bundle.',
        'ELECTION_NOT_READY',
      )
    }
    return buildElectionPublicBundle(election, artifactsConfig, election.onChainState)
  }

  async getPublicBundleByAnyId(id: string): Promise<ElectionPublicBundle> {
    return this.getPublicBundle(id)
  }

  async getInternalDeploymentConfig(portalElectionId: string): Promise<InternalElectionDeploymentConfig> {
    const { election, artifactsConfig } = await this.loadValidatedReadyArtifacts(portalElectionId)
    if (!election.merkleRoot || !election.snapshotHash) {
      throw new BadRequestError(
        'Election census must be frozen before deploying the voting contract.',
        'ELECTION_NOT_READY',
      )
    }
    if (!artifactsConfig.tallyPublicKey) {
      throw new BadRequestError(
        'Election DKG artifact must be imported before deploying the voting contract.',
        'ELECTION_NOT_READY',
      )
    }

    return {
      portalElectionId: election.id,
      openTime: election.openTime.toISOString(),
      closeTime: election.closeTime.toISOString(),
      candidateCount: artifactsConfig.candidateCount,
      merkleRoot: election.merkleRoot,
      snapshotHash: election.snapshotHash,
      tallyPublicKey: artifactsConfig.tallyPublicKey,
    }
  }

  async getInternalConfig(portalElectionId: string): Promise<{
    id: string
    state: ElectionState
    updatedAt: Date
    artifactsConfig: ReadyElectionArtifactsConfig
    onChainState: OnChainElectionState
  }> {
    const { election, artifactsConfig } = await this.loadValidatedReadyArtifacts(portalElectionId)
    if (!election.onChainState) {
      throw new BadRequestError(
        'Election is not deployed on-chain yet. Deploy and import the voting contracts before using the relayer.',
        'ELECTION_NOT_READY',
      )
    }
    return {
      id: election.id,
      state: election.state as ElectionState,
      updatedAt: election.updatedAt,
      artifactsConfig,
      onChainState: election.onChainState,
    }
  }

  async getInternalState(portalElectionId: string): Promise<{
    id: string
    state: ElectionState
    openTime: Date
    closeTime: Date
    merkleRoot: string | null
    snapshotHash: string | null
    updatedAt: Date
  }> {
    const record = await this.getRecordById(portalElectionId)
    return {
      id: record.id,
      state: record.state as ElectionState,
      openTime: record.openTime,
      closeTime: record.closeTime,
      merkleRoot: record.merkleRoot ?? null,
      snapshotHash: record.snapshotHash ?? null,
      updatedAt: record.updatedAt,
    }
  }

  async getResults(portalElectionId: string) {
    const election = await this.getRecordById(portalElectionId)

    if (election.state !== 'TALLYING' && election.state !== 'CLOSED') {
      throw new BadRequestError(
        `Results are only available during TALLYING or CLOSED states (current: ${election.state})`,
      )
    }

    return {
      state: election.state,
      results: election.results,
      votesCount: election.votesCount,
      options: election.options,
    }
  }

  async updateCounters(portalElectionId: string, counters: {
    registeredVotersCount?: number
    votesCount?: number
  }): Promise<void> {
    await db
      .update(elections)
      .set({
        ...(counters.registeredVotersCount !== undefined && {
          registeredVotersCount: counters.registeredVotersCount,
        }),
        ...(counters.votesCount !== undefined && {
          votesCount: counters.votesCount,
        }),
        updatedAt: new Date(),
      })
      .where(eq(elections.id, portalElectionId))
  }

  async publishResults(portalElectionId: string, userId: string): Promise<ElectionResponse> {
    const election = await this.getRecordById(portalElectionId)
    await rolesService.ensureAdminAccess(portalElectionId, userId)

    // Idempotent: already closed
    if (election.state === 'CLOSED') {
      return serializeElectionRecord(election)
    }

    if (election.state !== 'TALLYING') {
      throw new BadRequestError(
        `Results can only be published from TALLYING state (current: ${election.state})`,
      )
    }

    if (!election.results) {
      throw new BadRequestError(
        'No tally results imported yet. The tally ceremony must complete before the election can be closed.',
      )
    }

    const normalizedResults = normalizeStoredResults(election.options, election.results)
    const totalVotes = Object.values(normalizedResults).reduce((sum, count) => sum + count, 0)

    await db
      .update(elections)
      .set({
        state: 'CLOSED',
        results: normalizedResults,
        votesCount: totalVotes,
        updatedAt: new Date(),
      })
      .where(eq(elections.id, portalElectionId))

    return this.getById(portalElectionId)
  }

  async importTallyResult(portalElectionId: string, input: ImportedTallyResultInput): Promise<ElectionResponse> {
    const election = await this.getRecordById(portalElectionId)
    const tallyResult = normalizeImportedTallyResult(input)

    if (election.state === 'CLOSED') {
      const stored = trusteesConfigObject(election.trusteesConfig)
      const storedTally = hasObjectShape(stored.tallyResult)
        ? stored.tallyResult as { tallyId?: unknown; resultHash?: unknown }
        : null
      if (storedTally?.tallyId === tallyResult.tallyId) {
        if (storedTally.resultHash === tallyResult.resultHash) {
          return serializeElectionRecord(election)
        }
      } else {
        throw new BadRequestError(
          `Tally results can only be imported while the election is in TALLYING (current: ${election.state})`,
        )
      }
    } else if (election.state !== 'TALLYING') {
      throw new BadRequestError(
        `Tally results can only be imported while the election is in TALLYING (current: ${election.state})`,
      )
    }

    const expectedProtocolElectionId = deriveProtocolElectionId(election.id)
    if (tallyResult.protocolElectionId !== expectedProtocolElectionId) {
      throw new BadRequestError(
        `Tally result protocolElectionId (${tallyResult.protocolElectionId}) does not match ` +
        `the expected value for this election (${expectedProtocolElectionId})`,
      )
    }

    // Protocol integrity: padding slots beyond the actual options must be zero.
    // The crypto ballot always has MAX_CANDIDATES slots but this election uses
    // only options.length of them; any non-zero padding means a crypto bug.
    for (let i = election.options.length; i < tallyResult.candidateCount; i += 1) {
      if (tallyResult.votesAsNumbers[i] !== 0) {
        throw new BadRequestError(
          `Protocol integrity violation: non-zero vote count (${tallyResult.votesAsNumbers[i]}) ` +
          `at padding position ${i}. Election has ${election.options.length} options, ` +
          `protocol ballot has ${tallyResult.candidateCount} candidate slots. Padding must be zero.`,
        )
      }
    }

    // Map only the actual options to results (ignore zero-padding slots)
    const results = Object.fromEntries(
      election.options.map((option, index) => [option, tallyResult.votesAsNumbers[index] ?? 0]),
    )
    const totalVotes = Object.values(results).reduce((sum, count) => sum + count, 0)

    const trusteesConfig = {
      ...trusteesConfigObject(election.trusteesConfig),
      tallyResult: {
        specVersion: tallyResult.specVersion,
        protocolElectionId: tallyResult.protocolElectionId,
        tallyId: tallyResult.tallyId,
        candidateCount: tallyResult.candidateCount,
        votes: tallyResult.votes.map((value) => value.toString()),
        totalVotes: tallyResult.totalVotes.toString(),
        threshold: tallyResult.threshold,
        requiredTrustees: tallyResult.requiredTrustees,
        participatingTrustees: tallyResult.participatingTrustees,
        completedAt: tallyResult.completedAt,
        resultHash: tallyResult.resultHash,
        importedAt: new Date().toISOString(),
      },
    }

    // Import results and auto-transition to CLOSED
    await db
      .update(elections)
      .set({
        trusteesConfig,
        results,
        votesCount: totalVotes,
        state: 'CLOSED',
        updatedAt: new Date(),
      })
      .where(eq(elections.id, portalElectionId))

    logger.info('Tally result imported and election auto-closed', {
      portalElectionId,
      tallyId: tallyResult.tallyId,
      resultHash: tallyResult.resultHash,
      optionCount: election.options.length,
      candidateCount: tallyResult.candidateCount,
      totalVotes,
    })

    return this.getById(portalElectionId)
  }

  async importDkgArtifact(portalElectionId: string, artifact: DkgPublicArtifactInput): Promise<ElectionResponse> {
    const election = await this.getRecordById(portalElectionId)

    if (!['SETUP', 'REGISTRATION', 'VOTING'].includes(election.state)) {
      throw new BadRequestError(
        `DKG artifact can only be imported before tallying begins (current: ${election.state})`,
      )
    }

    const normalizedArtifact = normalizeImportedDkgArtifact(artifact)
    assertDkgArtifactIntegrity(deriveProtocolElectionId(election.id), normalizedArtifact)

    const trusteesConfig = {
      ...trusteesConfigObject(election.trusteesConfig),
      dkg: normalizedArtifact,
    }

    await db
      .update(elections)
      .set({
        trusteesConfig,
        updatedAt: new Date(),
      })
      .where(eq(elections.id, portalElectionId))

    return this.queueArtifactSynchronization(portalElectionId)
  }

  async synchronizeArtifacts(portalElectionId: string): Promise<ElectionResponse> {
    return this.syncArtifactsCore(portalElectionId, true)
  }

  async queueArtifactSynchronization(portalElectionId: string): Promise<ElectionResponse> {
    return this.syncArtifactsCore(portalElectionId, false)
  }

  private async syncArtifactsCore(portalElectionId: string, wait: boolean): Promise<ElectionResponse> {
    const election = await this.getRecordById(portalElectionId)
    if (await this.hasReusableReadyArtifacts(election)) {
      return serializeElectionRecord(election)
    }

    await this.persistPendingArtifacts(election)
    if (wait) {
      await this.getOrStartArtifactBuild(portalElectionId)
    } else {
      void this.getOrStartArtifactBuild(portalElectionId)
    }
    return this.getById(portalElectionId)
  }

  async synchronizeCensusUpload(portalElectionId: string, rosterCount: number): Promise<ElectionResponse> {
    await db
      .update(elections)
      .set({
        rosterCount,
        updatedAt: new Date(),
      })
      .where(eq(elections.id, portalElectionId))

    return this.queueArtifactSynchronization(portalElectionId)
  }

  private async hasReusableReadyArtifacts(election: ElectionRecord): Promise<boolean> {
    const dkgTallyPublicKey = readStoredDkgArtifact(election.trusteesConfig)?.tallyPublicKey ?? null

    try {
      const readyArtifacts = normalizeReadyArtifactsConfig(election.artifactsConfig ?? undefined, election.options.length)
      return !!readyArtifacts
        && await canReusePreparedArtifacts(readyArtifacts, election.options.length, dkgTallyPublicKey)
    } catch {
      return false
    }
  }

  private async loadValidatedReadyArtifacts(
    portalElectionId: string,
  ): Promise<{ election: ElectionRecord; artifactsConfig: ReadyElectionArtifactsConfig }> {
    let election = await this.getRecordById(portalElectionId)
    const dkgTallyPublicKey = readStoredDkgArtifact(election.trusteesConfig)?.tallyPublicKey ?? null

    const tryNormalize = (record: ElectionRecord): ReadyElectionArtifactsConfig | null => {
      if (record.artifactsConfig?.status !== 'ready') {
        return null
      }
      try {
        return normalizeReadyArtifactsConfig(record.artifactsConfig, record.options.length)
      } catch {
        return null
      }
    }

    const currentReadyArtifacts = tryNormalize(election)
    if (currentReadyArtifacts && await canReusePreparedArtifacts(currentReadyArtifacts, election.options.length, dkgTallyPublicKey)) {
      return { election, artifactsConfig: currentReadyArtifacts }
    }

    // Once an election has been deployed (state ≥ VOTING), its artifacts are
    // fixed at deploy time. A specId drift must NOT trigger a rebuild that
    // would clobber the on-chain anchors — but if the files are simply missing
    // from disk (e.g. server redeployed without persistent storage), re-copy
    // them: the computation is deterministic for the same tally public key.
    if (currentReadyArtifacts && election.state !== 'REGISTRATION') {
      if (await publishedArtifactsExistOnDisk(currentReadyArtifacts)) {
        return { election, artifactsConfig: currentReadyArtifacts }
      }
      // Files missing — fall through to rebuild
    }

    await this.getOrStartArtifactBuild(portalElectionId)
    election = await this.getRecordById(portalElectionId)

    if (!election.artifactsConfig) {
      throw new BadRequestError('Backend-managed crypto artifacts are not available yet')
    }

    if (election.artifactsConfig.status !== 'ready') {
      throw new BadRequestError(
        election.artifactsConfig.buildError
          ? `Crypto artifacts are not available: ${election.artifactsConfig.buildError}`
          : 'Backend-managed crypto artifacts are not available yet',
      )
    }

    const repairedArtifacts = normalizeReadyArtifactsConfig(election.artifactsConfig, election.options.length)
    if (repairedArtifacts && await canReusePreparedArtifacts(repairedArtifacts, election.options.length, dkgTallyPublicKey)) {
      return { election, artifactsConfig: repairedArtifacts }
    }

    throw new BadRequestError(
      'Crypto artifacts are inconsistent with the fixed circuit build. Rebuild Circuit-ZK and regenerate the published election artifacts.',
    )
  }

  private async persistPendingArtifacts(election: ElectionRecord): Promise<void> {
    const dkgArtifact = readStoredDkgArtifact(election.trusteesConfig)
    if (
      election.artifactsConfig?.status === 'pending'
      && election.artifactsConfig.candidateCount === MAX_CANDIDATES
      && election.artifactsConfig.merkleTreeDepth === FIXED_MERKLE_TREE_DEPTH
      && election.artifactsConfig.votesPerVoter === FIXED_VOTES_PER_VOTER
      && tallyPublicKeysMatch(election.artifactsConfig.tallyPublicKey, dkgArtifact?.tallyPublicKey)
    ) {
      return
    }

    const nextArtifactsConfig = electionCryptoService.pending({
      portalElectionId: election.id,
      options: election.options,
      currentArtifactsConfig: election.artifactsConfig,
      tallyPublicKey: dkgArtifact?.tallyPublicKey ?? null,
    })

    await db
      .update(elections)
      .set({
        artifactsConfig: nextArtifactsConfig,
        merkleRoot: null,
        snapshotHash: null,
        updatedAt: new Date(),
      })
      .where(eq(elections.id, election.id))

    if (this.artifactBuildJobs.has(election.id)) {
      this.artifactRebuildRequests.add(election.id)
    }
  }

  private getOrStartArtifactBuild(portalElectionId: string): Promise<void> {
    const runningJob = this.artifactBuildJobs.get(portalElectionId)
    if (runningJob) {
      return runningJob
    }

    const job = (async () => {
      try {
        await this.buildArtifacts(portalElectionId)
      } catch (error) {
        logger.error('Election artifact preparation failed', {
          portalElectionId,
          message: error instanceof Error ? error.message : String(error),
        })
      } finally {
        this.artifactBuildJobs.delete(portalElectionId)
      }

      if (this.artifactRebuildRequests.has(portalElectionId)) {
        this.artifactRebuildRequests.delete(portalElectionId)
        await this.getOrStartArtifactBuild(portalElectionId)
      }
    })()

    this.artifactBuildJobs.set(portalElectionId, job)
    return job
  }

  private async buildArtifacts(portalElectionId: string): Promise<void> {
    const election = await this.getRecordById(portalElectionId)
    const dkgTallyPublicKey = readStoredDkgArtifact(election.trusteesConfig)?.tallyPublicKey ?? null

    const context = {
      portalElectionId: election.id,
      options: election.options,
      currentArtifactsConfig: election.artifactsConfig,
      tallyPublicKey: dkgTallyPublicKey,
    }

    const nextArtifactsConfig = await (async () => {
      try {
        return await electionCryptoService.prepare(context)
      } catch (error) {
        return electionCryptoService.failure(
          context,
          error instanceof Error ? error : new Error(String(error)),
        )
      }
    })()

    const previousArtifacts = election.artifactsConfig
    const shouldClearFrozenSnapshot = previousArtifacts
      && previousArtifacts.status === 'ready'
      && nextArtifactsConfig.status === 'ready'
      && !election.onChainState  // Never clear a census that is already anchored on-chain
      && (
        previousArtifacts.specVersion !== nextArtifactsConfig.specVersion
        || previousArtifacts.merkleTreeDepth !== nextArtifactsConfig.merkleTreeDepth
      )

    await db
      .update(elections)
      .set({
        artifactsConfig: nextArtifactsConfig,
        ...(shouldClearFrozenSnapshot && {
          merkleRoot: null,
          snapshotHash: null,
        }),
        updatedAt: new Date(),
      })
      .where(eq(elections.id, portalElectionId))
  }

  async importDeployedContracts(
    portalElectionId: string,
    input: {
      electionContract: string
      verifierContract: string
      chainRef: string
      chainId: string
      blockNumber: number
      blockHash: string
      txHash: string
      deployer: string
      verifierKind: string | null
      importedBy?: string | null
    },
  ): Promise<ElectionResponse> {
    const election = await this.getRecordById(portalElectionId)
    if (election.state !== 'REGISTRATION') {
      throw new BadRequestError(
        `Cannot import deployed contracts outside REGISTRATION state (current: ${election.state})`,
      )
    }
    const current = (election.artifactsConfig as ElectionArtifactsConfig | null) ?? null
    if (!current) {
      throw new BadRequestError('Cannot import deployed contracts before artifacts are prepared')
    }
    if (current.status !== 'ready') {
      throw new BadRequestError('Cannot import deployed contracts before artifacts are ready')
    }
    if (!election.merkleRoot || !election.snapshotHash) {
      throw new BadRequestError('Cannot import deployed contracts before the census snapshot is frozen')
    }

    const snapshotAnchor = await verifyCensusSnapshotAnchor({
      rpcUrl: current.rpcUrl ?? env.BESU_RPC_URL,
      electionContract: input.electionContract,
      verifierContract: input.verifierContract,
      chainId: input.chainId,
      blockNumber: input.blockNumber,
      blockHash: input.blockHash,
      txHash: input.txHash,
      expectedProtocolElectionId: deriveProtocolElectionId(election.id),
      expectedMerkleRoot: election.merkleRoot,
      expectedSnapshotHash: election.snapshotHash,
    }).catch((error) => {
      throw new BadRequestError(
        `Deployed contract anchor verification failed: ${error instanceof Error ? error.message : String(error)}`,
      )
    })

    const normalizedSnapshotAnchor: CensusSnapshotAnchor = {
      ...snapshotAnchor,
      chainId: normalizeChainId(snapshotAnchor.chainId),
      electionContract: normalizeAddress(snapshotAnchor.electionContract, 'electionContract'),
      verifierContract: normalizeAddress(snapshotAnchor.verifierContract, 'verifierContract'),
    }
    const deployment: ElectionDeploymentInfo = {
      blockNumber: normalizedSnapshotAnchor.blockNumber,
      blockHash: normalizedSnapshotAnchor.blockHash,
      txHash: normalizedSnapshotAnchor.txHash,
      deployer: normalizeAddress(input.deployer, 'deployer'),
      verifierKind: input.verifierKind,
      deployedAt: normalizedSnapshotAnchor.verifiedAt,
    }

    await this.persistOnChainState(portalElectionId, {
      chainRef: input.chainRef.trim(),
      chainId: normalizedSnapshotAnchor.chainId,
      electionContract: normalizedSnapshotAnchor.electionContract,
      verifierContract: normalizedSnapshotAnchor.verifierContract,
      snapshotAnchor: normalizedSnapshotAnchor,
      deployment,
      importedAt: new Date().toISOString(),
      importedBy: input.importedBy?.trim() || null,
    })
    return this.getById(portalElectionId)
  }

  async persistOnChainState(
    portalElectionId: string,
    nextState: OnChainElectionState,
  ): Promise<void> {
    await db.transaction(async (tx) => {
      const locked = await tx.execute<{ on_chain_state: OnChainElectionState | null }>(sql`
        select on_chain_state
        from elections
        where id = ${portalElectionId}
        for update
      `)
      const rows = (locked as unknown as { rows?: Array<{ on_chain_state: OnChainElectionState | null }> }).rows
        ?? (locked as unknown as Array<{ on_chain_state: OnChainElectionState | null }>)
      const existing = rows[0]?.on_chain_state ?? null

      if (existing) {
        if (onChainStateCanonicalEquals(existing, nextState)) {
          return
        }
        throw new ConflictError('Election already has different verified on-chain state')
      }

      await tx
        .update(elections)
        .set({
          onChainState: nextState,
          updatedAt: new Date(),
        })
        .where(eq(elections.id, portalElectionId))
    })
  }

  private async getRecordById(
    portalElectionId: string,
    options: RecordLookupOptions = {},
  ): Promise<ElectionRecord> {
    const [election] = await db
      .select()
      .from(elections)
      .where(options.includeArchived
        ? eq(elections.id, portalElectionId)
        : and(
          eq(elections.id, portalElectionId),
          isNull(elections.archivedAt),
        ))
      .limit(1)

    if (!election) {
      throw new NotFoundError('Election')
    }

    return mapRowToElectionRecord(election)
  }
}

export const electionsService = new ElectionsService()

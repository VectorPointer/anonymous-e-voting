import {
  AUTH_PROVIDER_IDS,
  CENSUS_SNAPSHOT_STATES,
  EFFECTIVE_ELECTION_STATES,
  ELECTION_ROLES,
  ELECTION_STATES,
  ELECTION_TIERS,
} from '../types'
import type {
  AuthProviderAvailability,
  AuthResponse,
  CryptoCoreArtifactsConfig,
  CensusUploadResponse,
  CensusSnapshotAnchor,
  CensusSnapshotStatus,
  DashboardResponse,
  UserProfile,
  Election,
  ElectionPublicBundle,
  RoleUser,
  EffectiveElectionState,
  ElectionState,
  ElectionTier,
  ElectionRole,
  VoterAccessConfig,
  PlatformUserSummary,
  RegistrationAccessResponse,
  RegisterCommitmentResponse,
  ElectionArtifactsConfig,
  DkgStatusSummary,
  OnChainElectionState,
  ProtocolSpecVersion,
} from '../types'

function asRecord(value: unknown, label: string): Record<string, unknown>
{
  if (!value || typeof value !== 'object' || Array.isArray(value))
  {
    throw new Error(`${label} must be an object`)
  }
  return value as Record<string, unknown>
}

function asString(value: unknown, label: string): string
{
  if (typeof value !== 'string')
  {
    throw new Error(`${label} must be a string`)
  }
  return value
}

function asNullableString(value: unknown, label: string): string | null
{
  if (value === null)
  {
    return null
  }
  return asString(value, label)
}

function asBoolean(value: unknown, label: string): boolean
{
  if (typeof value !== 'boolean')
  {
    throw new Error(`${label} must be a boolean`)
  }
  return value
}

function asNumber(value: unknown, label: string): number
{
  if (typeof value !== 'number' || !Number.isFinite(value))
  {
    throw new Error(`${label} must be a finite number`)
  }
  return value
}

function asInteger(value: unknown, label: string): number
{
  const parsed = asNumber(value, label)
  if (!Number.isInteger(parsed))
  {
    throw new Error(`${label} must be an integer`)
  }
  return parsed
}

function asIsoDateString(value: unknown, label: string): string
{
  const parsed = asString(value, label)
  if (Number.isNaN(Date.parse(parsed)))
  {
    throw new Error(`${label} must be a valid date string`)
  }
  return parsed
}

function asEnum<T extends readonly string[]>(value: unknown, allowed: T, label: string): T[number]
{
  const parsed = asString(value, label)
  if (!allowed.includes(parsed))
  {
    throw new Error(`${label} must be one of: ${allowed.join(', ')}`)
  }
  return parsed as T[number]
}

function asStringArray(value: unknown, label: string): string[]
{
  if (!Array.isArray(value))
  {
    throw new Error(`${label} must be an array`)
  }
  return value.map((entry, index) => asString(entry, `${label}[${index}]`))
}

function asObjectArray<T>(value: unknown, label: string, parser: (entry: unknown, index: number) => T): T[]
{
  if (!Array.isArray(value))
  {
    throw new Error(`${label} must be an array`)
  }
  return value.map((entry, index) => parser(entry, index))
}

function asRecordNumber(value: unknown, label: string): Record<string, number>
{
  const parsed = asRecord(value, label)
  const entries = Object.entries(parsed).map(([key, entryValue]) => [
    asString(key, `${label} key`),
    asInteger(entryValue, `${label}.${key}`),
  ] as const)
  return Object.fromEntries(entries)
}

function parseElectionState(value: unknown, label: string): ElectionState
{
  return asEnum(value, ELECTION_STATES, label)
}

function parseEffectiveElectionState(value: unknown, label: string): EffectiveElectionState
{
  return asEnum(value, EFFECTIVE_ELECTION_STATES, label)
}

function parseElectionTier(value: unknown, label: string): ElectionTier
{
  return asEnum(value, ELECTION_TIERS, label)
}

function parseElectionRole(value: unknown, label: string): ElectionRole
{
  return asEnum(value, ELECTION_ROLES, label)
}

function parseVoterAccessConfig(value: unknown, label: string): VoterAccessConfig
{
  asRecord(value, label)
  return { mode: 'csv-upload' }
}

function parseElectionArtifactsConfig(value: unknown, label: string): ElectionArtifactsConfig
{
  const record = asRecord(value, label)
  const cryptoCoreRecord = record.cryptoCore === undefined || record.cryptoCore === null
    ? null
    : asRecord(record.cryptoCore, `${label}.cryptoCore`)
  const cryptoCore: CryptoCoreArtifactsConfig | null = cryptoCoreRecord
    ? {
        jsUrl: cryptoCoreRecord.jsUrl === undefined ? null : asNullableString(cryptoCoreRecord.jsUrl, `${label}.cryptoCore.jsUrl`),
        jsHash: cryptoCoreRecord.jsHash === undefined ? null : asNullableString(cryptoCoreRecord.jsHash, `${label}.cryptoCore.jsHash`),
        wasmUrl: cryptoCoreRecord.wasmUrl === undefined ? null : asNullableString(cryptoCoreRecord.wasmUrl, `${label}.cryptoCore.wasmUrl`),
        wasmHash: cryptoCoreRecord.wasmHash === undefined ? null : asNullableString(cryptoCoreRecord.wasmHash, `${label}.cryptoCore.wasmHash`),
      }
    : null

  return {
    ...record,
    status: record.status === undefined || record.status === null
      ? null
      : asEnum(record.status, ['pending', 'ready', 'failed'] as const, `${label}.status`),
    specVersion: record.specVersion === undefined
      ? null
      : asNullableString(record.specVersion, `${label}.specVersion`) as ProtocolSpecVersion | null,
    candidateCount: record.candidateCount === undefined ? null : asInteger(record.candidateCount, `${label}.candidateCount`),
    merkleTreeDepth: record.merkleTreeDepth === undefined ? null : asInteger(record.merkleTreeDepth, `${label}.merkleTreeDepth`),
    merkleTreeCapacity: record.merkleTreeCapacity === undefined ? null : asInteger(record.merkleTreeCapacity, `${label}.merkleTreeCapacity`),
    votesPerVoter: record.votesPerVoter === undefined ? null : asInteger(record.votesPerVoter, `${label}.votesPerVoter`),
    voteKeysBundleUrl: record.voteKeysBundleUrl === undefined ? null : asNullableString(record.voteKeysBundleUrl, `${label}.voteKeysBundleUrl`),
    voteKeysBundleHash: record.voteKeysBundleHash === undefined ? null : asNullableString(record.voteKeysBundleHash, `${label}.voteKeysBundleHash`),
    cryptoCore,
    relayerUrl: record.relayerUrl === undefined ? null : asNullableString(record.relayerUrl, `${label}.relayerUrl`),
    bundleVersion: record.bundleVersion === undefined ? null : asNullableString(record.bundleVersion, `${label}.bundleVersion`),
    tallyPublicKey: record.tallyPublicKey === undefined ? null : asNullableString(record.tallyPublicKey, `${label}.tallyPublicKey`),
    preparedAt: record.preparedAt === undefined ? null : asNullableString(record.preparedAt, `${label}.preparedAt`),
    buildError: record.buildError === undefined ? null : asNullableString(record.buildError, `${label}.buildError`),
    specId: record.specId === undefined ? null : asNullableString(record.specId, `${label}.specId`),
  }
}

function parseCensusSnapshotAnchor(value: unknown, label: string): CensusSnapshotAnchor
{
  const record = asRecord(value, label)
  return {
    electionContract: asString(record.electionContract, `${label}.electionContract`),
    verifierContract: asString(record.verifierContract, `${label}.verifierContract`),
    chainId: asString(record.chainId, `${label}.chainId`),
    merkleRoot: asString(record.merkleRoot, `${label}.merkleRoot`),
    snapshotHash: asString(record.snapshotHash, `${label}.snapshotHash`),
    blockNumber: asInteger(record.blockNumber, `${label}.blockNumber`),
    blockHash: asString(record.blockHash, `${label}.blockHash`),
    txHash: asString(record.txHash, `${label}.txHash`),
    verifiedAt: asIsoDateString(record.verifiedAt, `${label}.verifiedAt`),
  }
}

function parseOnChainElectionState(value: unknown, label: string): OnChainElectionState
{
  const record = asRecord(value, label)
  const deployment = asRecord(record.deployment, `${label}.deployment`)
  return {
    chainRef: asString(record.chainRef, `${label}.chainRef`),
    chainId: asString(record.chainId, `${label}.chainId`),
    electionContract: asString(record.electionContract, `${label}.electionContract`),
    verifierContract: asString(record.verifierContract, `${label}.verifierContract`),
    snapshotAnchor: parseCensusSnapshotAnchor(record.snapshotAnchor, `${label}.snapshotAnchor`),
    deployment: {
      blockNumber: asInteger(deployment.blockNumber, `${label}.deployment.blockNumber`),
      blockHash: asString(deployment.blockHash, `${label}.deployment.blockHash`),
      txHash: asString(deployment.txHash, `${label}.deployment.txHash`),
      deployer: asString(deployment.deployer, `${label}.deployment.deployer`),
      verifierKind: asNullableString(deployment.verifierKind, `${label}.deployment.verifierKind`),
      deployedAt: asIsoDateString(deployment.deployedAt, `${label}.deployment.deployedAt`),
    },
    importedAt: asIsoDateString(record.importedAt, `${label}.importedAt`),
    importedBy: asNullableString(record.importedBy, `${label}.importedBy`),
  }
}

function parseCensusSnapshotStatus(value: unknown, label: string): CensusSnapshotStatus
{
  const record = asRecord(value, label)
  return {
    state: asEnum(record.state, CENSUS_SNAPSHOT_STATES, `${label}.state`),
    frozen: asBoolean(record.frozen, `${label}.frozen`),
    anchored: asBoolean(record.anchored, `${label}.anchored`),
    reason: asNullableString(record.reason, `${label}.reason`),
    anchor: record.anchor == null ? null : parseCensusSnapshotAnchor(record.anchor, `${label}.anchor`),
  }
}

function parseAuthProvider(value: unknown, index: number): AuthProviderAvailability
{
  const record = asRecord(value, `Auth provider ${index}`)
  return {
    id: asEnum(record.id, AUTH_PROVIDER_IDS, `Auth provider ${index}.id`),
    enabled: asBoolean(record.enabled, `Auth provider ${index}.enabled`),
    label: asString(record.label, `Auth provider ${index}.label`),
  }
}

function parseDashboardSummaryBase(value: unknown, label: string)
{
  const record = asRecord(value, label)
  return {
    portalElectionId: asString(record.portalElectionId, `${label}.portalElectionId`),
    title: asString(record.title, `${label}.title`),
    description: asNullableString(record.description, `${label}.description`),
    state: parseElectionState(record.state, `${label}.state`),
    tier: parseElectionTier(record.tier, `${label}.tier`),
    options: asStringArray(record.options, `${label}.options`),
    openTime: asIsoDateString(record.openTime, `${label}.openTime`),
    closeTime: asIsoDateString(record.closeTime, `${label}.closeTime`),
    votesCount: asInteger(record.votesCount, `${label}.votesCount`),
    rosterCount: asInteger(record.rosterCount, `${label}.rosterCount`),
    registeredVotersCount: asInteger(record.registeredVotersCount, `${label}.registeredVotersCount`),
    createdAt: asIsoDateString(record.createdAt, `${label}.createdAt`),
  }
}

export function parseAuthProvidersResponse(value: unknown): AuthProviderAvailability[]
{
  return asObjectArray(value, 'Auth providers', parseAuthProvider)
}

export function parseAuthResponse(value: unknown): AuthResponse
{
  const record = asRecord(value, 'Auth response')
  const user = asRecord(record.user, 'Auth response.user')

  return {
    accessToken: asString(record.accessToken, 'Auth response.accessToken'),
    refreshToken: asString(record.refreshToken, 'Auth response.refreshToken'),
    accessTokenExpiresAt: asIsoDateString(record.accessTokenExpiresAt, 'Auth response.accessTokenExpiresAt'),
    refreshTokenExpiresAt: asIsoDateString(record.refreshTokenExpiresAt, 'Auth response.refreshTokenExpiresAt'),
    provider: asEnum(record.provider, AUTH_PROVIDER_IDS, 'Auth response.provider'),
    user: {
      id: asString(user.id, 'Auth response.user.id'),
      email: asString(user.email, 'Auth response.user.email'),
      name: asNullableString(user.name, 'Auth response.user.name'),
    },
  }
}

export function parseUserProfile(value: unknown): UserProfile
{
  const record = asRecord(value, 'User profile')
  return {
    id: asString(record.id, 'User profile.id'),
    email: asString(record.email, 'User profile.email'),
    name: asNullableString(record.name, 'User profile.name'),
    createdAt: asIsoDateString(record.createdAt, 'User profile.createdAt'),
  }
}

export function parseDashboardResponse(value: unknown): DashboardResponse
{
  const record = asRecord(value, 'Dashboard response')

  return {
    asAdmin: asObjectArray(record.asAdmin, 'Dashboard response.asAdmin', (entry, index) =>
    {
      const parsed = parseDashboardSummaryBase(entry, `Dashboard response.asAdmin[${index}]`)
      const adminRecord = asRecord(entry, `Dashboard response.asAdmin[${index}]`)
      return {
        ...parsed,
        isCreator: asBoolean(adminRecord.isCreator, `Dashboard response.asAdmin[${index}].isCreator`),
        paymentStatus: asNullableString(adminRecord.paymentStatus, `Dashboard response.asAdmin[${index}].paymentStatus`),
      }
    }),
    asVoter: asObjectArray(record.asVoter, 'Dashboard response.asVoter', (entry, index) =>
    {
      const parsed = parseDashboardSummaryBase(entry, `Dashboard response.asVoter[${index}]`)
      const voterRecord = asRecord(entry, `Dashboard response.asVoter[${index}]`)
      return {
        ...parsed,
        hasVoted: asBoolean(voterRecord.hasVoted, `Dashboard response.asVoter[${index}].hasVoted`),
        votedAt: asNullableString(voterRecord.votedAt, `Dashboard response.asVoter[${index}].votedAt`),
        results: voterRecord.results === null ? null : asRecordNumber(voterRecord.results, `Dashboard response.asVoter[${index}].results`),
      }
    }),
    asAuditor: asObjectArray(record.asAuditor, 'Dashboard response.asAuditor', (entry, index) =>
    {
      const parsed = parseDashboardSummaryBase(entry, `Dashboard response.asAuditor[${index}]`)
      const auditorRecord = asRecord(entry, `Dashboard response.asAuditor[${index}]`)
      return {
        ...parsed,
        results: auditorRecord.results === null ? null : asRecordNumber(auditorRecord.results, `Dashboard response.asAuditor[${index}].results`),
      }
    }),
  }
}

function parseDkgStatus(value: unknown): DkgStatusSummary
{
  if (typeof value !== 'object' || value === null)
  {
    return {
      imported: false,
      ceremonyId: null,
      threshold: null,
      trusteeCount: null,
      tallyPublicKey: null,
      artifactHash: null,
      completedAt: null,
      importedAt: null,
      trustees: null,
    }
  }

  const record = value as Record<string, unknown>
  return {
    imported: record.imported === true,
    ceremonyId: typeof record.ceremonyId === 'string' ? record.ceremonyId : null,
    threshold: typeof record.threshold === 'number' ? record.threshold : null,
    trusteeCount: typeof record.trusteeCount === 'number' ? record.trusteeCount : null,
    tallyPublicKey: typeof record.tallyPublicKey === 'string' ? record.tallyPublicKey : null,
    artifactHash: typeof record.artifactHash === 'string' ? record.artifactHash : null,
    completedAt: typeof record.completedAt === 'string' ? record.completedAt : null,
    importedAt: typeof record.importedAt === 'string' ? record.importedAt : null,
    trustees: Array.isArray(record.trustees)
      ? record.trustees.map((t: Record<string, unknown>) => ({
        trusteeId: String(t.trusteeId),
        trusteeIndex: Number(t.trusteeIndex),
        operationalPublicKey: String(t.operationalPublicKey),
      }))
      : null,
  }
}

export function parseElection(value: unknown): Election
{
  const record = asRecord(value, 'Election')
  return {
    portalElectionId: asString(record.portalElectionId, 'Election.portalElectionId'),
    title: asString(record.title, 'Election.title'),
    description: asNullableString(record.description, 'Election.description'),
    options: asStringArray(record.options, 'Election.options'),
    openTime: asIsoDateString(record.openTime, 'Election.openTime'),
    closeTime: asIsoDateString(record.closeTime, 'Election.closeTime'),
    state: parseElectionState(record.state, 'Election.state'),
    effectiveState: record.effectiveState === undefined
      ? parseElectionState(record.state, 'Election.state')
      : parseEffectiveElectionState(record.effectiveState, 'Election.effectiveState'),
    effectiveStateReason: record.effectiveStateReason === undefined || record.effectiveStateReason === null
      ? null
      : asString(record.effectiveStateReason, 'Election.effectiveStateReason'),
    tier: parseElectionTier(record.tier, 'Election.tier'),
    votesCount: asInteger(record.votesCount, 'Election.votesCount'),
    rosterCount: asInteger(record.rosterCount, 'Election.rosterCount'),
    registeredVotersCount: asInteger(record.registeredVotersCount, 'Election.registeredVotersCount'),
    merkleRoot: record.merkleRoot === undefined ? null : asNullableString(record.merkleRoot, 'Election.merkleRoot'),
    snapshotHash: record.snapshotHash === undefined ? null : asNullableString(record.snapshotHash, 'Election.snapshotHash'),
    censusSnapshotStatus: parseCensusSnapshotStatus(record.censusSnapshotStatus, 'Election.censusSnapshotStatus'),
    artifactsConfig: record.artifactsConfig === undefined || record.artifactsConfig === null
      ? null
      : parseElectionArtifactsConfig(record.artifactsConfig, 'Election.artifactsConfig'),
    onChainState: record.onChainState === undefined || record.onChainState === null
      ? null
      : parseOnChainElectionState(record.onChainState, 'Election.onChainState'),
    dkgStatus: parseDkgStatus(record.dkgStatus),
    results: record.results === undefined || record.results === null
      ? null
      : asRecordNumber(record.results, 'Election.results'),
    voterAccessConfig: record.voterAccessConfig === undefined || record.voterAccessConfig === null
      ? { mode: 'csv-upload' }
      : parseVoterAccessConfig(record.voterAccessConfig, 'Election.voterAccessConfig'),
    createdAt: asIsoDateString(record.createdAt, 'Election.createdAt'),
    updatedAt: asIsoDateString(record.updatedAt, 'Election.updatedAt'),
  }
}

export function parseRoleUsers(value: unknown): RoleUser[]
{
  return asObjectArray(value, 'Role users', (entry, index) =>
  {
    const record = asRecord(entry, `Role users[${index}]`)
    return {
      userId: asString(record.userId, `Role users[${index}].userId`),
      email: asString(record.email, `Role users[${index}].email`),
      name: asNullableString(record.name, `Role users[${index}].name`),
      role: parseElectionRole(record.role, `Role users[${index}].role`),
      isCreator: record.isCreator === undefined ? undefined : asBoolean(record.isCreator, `Role users[${index}].isCreator`),
      hasVoted: record.hasVoted === undefined ? undefined : asBoolean(record.hasVoted, `Role users[${index}].hasVoted`),
      votedAt: record.votedAt === undefined ? undefined : asNullableString(record.votedAt, `Role users[${index}].votedAt`),
      voteReceiptHash: record.voteReceiptHash === undefined ? undefined : asNullableString(record.voteReceiptHash, `Role users[${index}].voteReceiptHash`),
      createdAt: asIsoDateString(record.createdAt, `Role users[${index}].createdAt`),
    }
  })
}

export function parsePlatformUserSummaries(value: unknown): PlatformUserSummary[]
{
  return asObjectArray(value, 'Platform users', (entry, index) =>
  {
    const record = asRecord(entry, `Platform users[${index}]`)
    return {
      id: asString(record.id, `Platform users[${index}].id`),
      email: asString(record.email, `Platform users[${index}].email`),
      name: asNullableString(record.name, `Platform users[${index}].name`),
    }
  })
}

export function parseElectionStateResponse(
  value: unknown,
): { state: ElectionState; registeredVotersCount: number; votesCount: number; merkleRoot: string | null; snapshotHash: string | null }
{
  const record = asRecord(value, 'Election state response')
  return {
    state: parseElectionState(record.state, 'Election state response.state'),
    registeredVotersCount: asInteger(record.registeredVotersCount, 'Election state response.registeredVotersCount'),
    votesCount: asInteger(record.votesCount, 'Election state response.votesCount'),
    merkleRoot: asNullableString(record.merkleRoot, 'Election state response.merkleRoot'),
    snapshotHash: asNullableString(record.snapshotHash, 'Election state response.snapshotHash'),
  }
}

export function parseElectionResultsResponse(
  value: unknown,
): { state: ElectionState; results: Record<string, number> | null; votesCount: number; options: string[] }
{
  const record = asRecord(value, 'Election results response')
  return {
    state: parseElectionState(record.state, 'Election results response.state'),
    results: record.results === null ? null : asRecordNumber(record.results, 'Election results response.results'),
    votesCount: asInteger(record.votesCount, 'Election results response.votesCount'),
    options: asStringArray(record.options, 'Election results response.options'),
  }
}

export function parseMessageResponse(value: unknown): { message: string }
{
  const record = asRecord(value, 'Message response')
  return {
    message: asString(record.message, 'Message response.message'),
  }
}

export function parseCommitmentResponse(value: unknown): { commitment: string }
{
  const record = asRecord(value, 'Commitment response')
  return {
    commitment: asString(record.commitment, 'Commitment response.commitment'),
  }
}

export function parseRegisterCommitmentResponse(value: unknown): RegisterCommitmentResponse
{
  const record = asRecord(value, 'Register commitment response')
  return {
    commitment: asString(record.commitment, 'Register commitment response.commitment'),
    acceptedAt: asIsoDateString(record.acceptedAt, 'Register commitment response.acceptedAt'),
    signature: asNullableString(record.signature, 'Register commitment response.signature'),
  }
}

export function parseCensusUploadResponse(value: unknown): CensusUploadResponse
{
  const record = asRecord(value, 'Census upload response')
  const format = asString(record.format, 'Census upload response.format')
  if (format !== 'user;code')
  {
    throw new Error('Census upload response.format must be "user;code"')
  }
  return {
    inserted: asInteger(record.inserted, 'Census upload response.inserted'),
    rows: asInteger(record.rows, 'Census upload response.rows'),
    format,
  }
}

export function parseRegistrationAccessResponse(value: unknown): RegistrationAccessResponse
{
  const record = asRecord(value, 'Registration access response')
  return {
    registrationToken: asString(record.registrationToken, 'Registration access response.registrationToken'),
    registrationTokenExpiresAt: asIsoDateString(record.registrationTokenExpiresAt, 'Registration access response.registrationTokenExpiresAt'),
  }
}

export function parseElectionPublicBundle(value: unknown): ElectionPublicBundle
{
  const record = asRecord(value, 'Election public bundle')
  const artifactsConfig = parseElectionArtifactsConfig(record.artifactsConfig, 'Election public bundle.artifactsConfig')
  const publicArtifactsRecord = asRecord(record.artifactsConfig, 'Election public bundle.artifactsConfig')
  const cryptoCore = artifactsConfig.cryptoCore

  if (
    artifactsConfig.specVersion === null
    || artifactsConfig.specVersion === undefined
    || artifactsConfig.candidateCount === null
    || artifactsConfig.merkleTreeDepth === null
    || artifactsConfig.merkleTreeCapacity === null
    || artifactsConfig.votesPerVoter === null
    || artifactsConfig.voteKeysBundleUrl === null
    || artifactsConfig.voteKeysBundleHash === null
    || cryptoCore === null
    || cryptoCore === undefined
    || cryptoCore.jsUrl === null
    || cryptoCore.jsUrl === undefined
    || cryptoCore.jsHash === null
    || cryptoCore.jsHash === undefined
    || cryptoCore.wasmUrl === null
    || cryptoCore.wasmUrl === undefined
    || cryptoCore.wasmHash === null
    || cryptoCore.wasmHash === undefined
    || artifactsConfig.relayerUrl === null
    || artifactsConfig.bundleVersion === null
  ) {
    throw new Error('Election public bundle.artifactsConfig is incomplete')
  }

  const verifierContract = asString(publicArtifactsRecord.verifierContract, 'Election public bundle.artifactsConfig.verifierContract')
  const electionContract = asString(publicArtifactsRecord.electionContract, 'Election public bundle.artifactsConfig.electionContract')
  const chainId = asString(publicArtifactsRecord.chainId, 'Election public bundle.artifactsConfig.chainId')

  const normalizedArtifacts = {
    specVersion: artifactsConfig.specVersion as ProtocolSpecVersion,
    candidateCount: artifactsConfig.candidateCount as number,
    merkleTreeDepth: artifactsConfig.merkleTreeDepth as number,
    merkleTreeCapacity: artifactsConfig.merkleTreeCapacity as number,
    votesPerVoter: artifactsConfig.votesPerVoter as number,
    voteKeysBundleUrl: artifactsConfig.voteKeysBundleUrl as string,
    voteKeysBundleHash: artifactsConfig.voteKeysBundleHash as string,
    cryptoCore: {
      jsUrl: cryptoCore.jsUrl as string,
      jsHash: cryptoCore.jsHash as string,
      wasmUrl: cryptoCore.wasmUrl as string,
      wasmHash: cryptoCore.wasmHash as string,
    },
    verifierContract,
    electionContract,
    chainId,
    relayerUrl: artifactsConfig.relayerUrl as string,
    bundleVersion: artifactsConfig.bundleVersion as string,
    tallyPublicKey: artifactsConfig.tallyPublicKey,
  }

  const specVersion = asString(record.specVersion, 'Election public bundle.specVersion') as ProtocolSpecVersion
  if (normalizedArtifacts.specVersion !== specVersion) {
    throw new Error('Election public bundle specVersion does not match artifactsConfig.specVersion')
  }

  const options = asStringArray(record.options, 'Election public bundle.options')
  const candidateCount = asInteger(record.candidateCount, 'Election public bundle.candidateCount')
  if (normalizedArtifacts.candidateCount !== candidateCount) {
    throw new Error('Election public bundle.candidateCount does not match artifactsConfig.candidateCount')
  }
  if (candidateCount < options.length) {
    throw new Error('Election public bundle.candidateCount must be greater than or equal to options.length')
  }

  return {
    specVersion,
    portalElectionId: asString(record.portalElectionId, 'Election public bundle.portalElectionId'),
    state: parseElectionState(record.state, 'Election public bundle.state'),
    title: asString(record.title, 'Election public bundle.title'),
    options,
    openTime: asIsoDateString(record.openTime, 'Election public bundle.openTime'),
    closeTime: asIsoDateString(record.closeTime, 'Election public bundle.closeTime'),
    candidateCount,
    votesPerVoter: asInteger(record.votesPerVoter, 'Election public bundle.votesPerVoter'),
    merkleTreeDepth: asInteger(record.merkleTreeDepth, 'Election public bundle.merkleTreeDepth'),
    merkleTreeCapacity: asInteger(record.merkleTreeCapacity, 'Election public bundle.merkleTreeCapacity'),
    merkleRoot: asNullableString(record.merkleRoot, 'Election public bundle.merkleRoot'),
    snapshotHash: asNullableString(record.snapshotHash, 'Election public bundle.snapshotHash'),
    snapshotUrl: asNullableString(record.snapshotUrl, 'Election public bundle.snapshotUrl'),
    tallyPublicKey: asNullableString(record.tallyPublicKey, 'Election public bundle.tallyPublicKey'),
    artifactsConfig: normalizedArtifacts,
    relayerUrl: asString(record.relayerUrl, 'Election public bundle.relayerUrl'),
    bundleHash: asString(record.bundleHash, 'Election public bundle.bundleHash'),
    bundleSignatureEd25519: asNullableString(record.bundleSignatureEd25519, 'Election public bundle.bundleSignatureEd25519'),
  }
}

// ──────────────────────────────────────────────────────────
// Voting protocol parsers — Merkle path
// ──────────────────────────────────────────────────────────

import type {
  FrozenCensusSnapshot,
} from '../types'

export function parseFrozenCensusSnapshot(value: unknown): FrozenCensusSnapshot
{
  const record = asRecord(value, 'Frozen census snapshot')
  const commitments = asStringArray(record.commitments, 'Frozen census snapshot.commitments')

  commitments.forEach((commitment, index) => {
    if (!/^0x[a-fA-F0-9]{64}$/.test(commitment)) {
      throw new Error(`Frozen census snapshot.commitments[${index}] must be a 32-byte hex value`)
    }
  })

  return {
    specVersion: asString(record.specVersion, 'Frozen census snapshot.specVersion') as ProtocolSpecVersion,
    portalElectionId: asString(record.portalElectionId, 'Frozen census snapshot.portalElectionId'),
    protocolElectionId: asString(record.protocolElectionId, 'Frozen census snapshot.protocolElectionId'),
    merkleTreeDepth: asInteger(record.merkleTreeDepth, 'Frozen census snapshot.merkleTreeDepth'),
    commitmentCount: asInteger(record.commitmentCount, 'Frozen census snapshot.commitmentCount'),
    commitments,
  }
}

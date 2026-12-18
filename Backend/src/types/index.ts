import { PROTOCOL_SPEC_VERSION as SHARED_PROTOCOL_SPEC_VERSION } from '../../../Shared/crypto/protocol.js'
import {
  AUTH_PROVIDER_IDS,
  CENSUS_SNAPSHOT_STATES,
  CHAIN_PROFILES,
  EFFECTIVE_ELECTION_STATES,
  ELECTION_ROLES,
  ELECTION_STATES,
  ELECTION_TIERS,
  VOTER_ACCESS_MODES,
} from '../../../Shared/crypto/contracts.js'
import type {
  AuthProviderAvailability as SharedAuthProviderAvailability,
  AuthProviderId as SharedAuthProviderId,
  ElectionPublicArtifactsConfig as SharedElectionPublicArtifactsConfig,
  ElectionPublicBundle as SharedElectionPublicBundle,
  ElectionDeploymentInfo as SharedElectionDeploymentInfo,
  OnChainElectionState as SharedOnChainElectionState,
  ChainProfile as SharedChainProfile,
  ElectionRole as SharedElectionRole,
  ElectionState as SharedElectionState,
  ElectionTier as SharedElectionTier,
  EffectiveElectionState as SharedEffectiveElectionState,
  CensusSnapshotAnchor as SharedCensusSnapshotAnchor,
  CensusSnapshotStatus as SharedCensusSnapshotStatus,
  DkgStatusSummary as SharedDkgStatusSummary,
  VoterAccessConfig as SharedVoterAccessConfig,
  VoterAccessMode as SharedVoterAccessMode,
} from '../../../Shared/crypto/contracts.js'
import type {
  AuditableElectionSummary as SharedAuditableElectionSummary,
  AuditableElectionsResponse as SharedAuditableElectionsResponse,
  AuditBundle as SharedAuditBundle,
  AuditCensus as SharedAuditCensus,
  AuditCensusSnapshot as SharedAuditCensusSnapshot,
  AuditChain as SharedAuditChain,
  AuditChainLog as SharedAuditChainLog,
  AuditChainLogHeader as SharedAuditChainLogHeader,
  AuditChainLogPartialEvent as SharedAuditChainLogPartialEvent,
  AuditChainLogTallyFinalizedEvent as SharedAuditChainLogTallyFinalizedEvent,
  AuditChainLogVoteEvent as SharedAuditChainLogVoteEvent,
  AuditOverview as SharedAuditOverview,
  AuditRegistrations as SharedAuditRegistrations,
  AuditRoster as SharedAuditRoster,
  AuditRosterEntry as SharedAuditRosterEntry,
  AuditTally as SharedAuditTally,
} from '../../../Shared/audit/contracts.js'

// ──────────────────────────────────────────────────────────
// Election
// ──────────────────────────────────────────────────────────

export { AUTH_PROVIDER_IDS, CENSUS_SNAPSHOT_STATES, CHAIN_PROFILES, EFFECTIVE_ELECTION_STATES, ELECTION_ROLES, ELECTION_STATES, ELECTION_TIERS, VOTER_ACCESS_MODES }

export type ElectionState = SharedElectionState
export type ElectionTier = SharedElectionTier
export type ChainProfile = SharedChainProfile
export type EffectiveElectionState = SharedEffectiveElectionState
export type CensusSnapshotAnchor = SharedCensusSnapshotAnchor
export type CensusSnapshotStatus = SharedCensusSnapshotStatus

/** Valid state transitions */
export const STATE_TRANSITIONS: Record<ElectionState, ElectionState[]> = {
  SETUP: ['REGISTRATION'],
  REGISTRATION: ['VOTING'],
  VOTING: ['TALLYING'],
  TALLYING: ['CLOSED'],
  CLOSED: [],
}

// ──────────────────────────────────────────────────────────
// Roles
// ──────────────────────────────────────────────────────────

export type ElectionRole = SharedElectionRole
export type VoterAccessMode = SharedVoterAccessMode
export type VoterAccessConfig = SharedVoterAccessConfig

export const CRYPTO_ARTIFACT_STATUSES = ['pending', 'ready', 'failed'] as const
export type CryptoArtifactStatus = (typeof CRYPTO_ARTIFACT_STATUSES)[number]

export const PROTOCOL_SPEC_VERSION = SHARED_PROTOCOL_SPEC_VERSION
export type ProtocolSpecVersion = typeof PROTOCOL_SPEC_VERSION

export interface CryptoCoreArtifactsConfig {
  jsUrl: string | null
  jsHash: string | null
  wasmUrl: string | null
  wasmHash: string | null
}

export interface CryptoArtifactIntegrity {
  voteKeysCandidateCount: number
  verifierPublicInputCount: number
}

export type ElectionDeploymentInfo = SharedElectionDeploymentInfo
export type OnChainElectionState = SharedOnChainElectionState

export interface ElectionCryptoArtifactsConfig {
  status: CryptoArtifactStatus
  specVersion: ProtocolSpecVersion
  candidateCount: number
  merkleTreeDepth: number
  merkleTreeCapacity: number
  votesPerVoter: number
  voteKeysBundleUrl: string | null
  voteKeysBundleHash: string | null
  cryptoCore: CryptoCoreArtifactsConfig
  relayerUrl: string | null
  bundleVersion: string | null
  tallyPublicKey?: string | null
  preparedAt?: string | null
  buildError?: string | null
  specId?: string | null
  artifactIntegrity?: CryptoArtifactIntegrity | null
  rpcUrl?: string | null
}

export type ElectionArtifactsConfig = ElectionCryptoArtifactsConfig

export interface ReadyCryptoCoreArtifactsConfig extends CryptoCoreArtifactsConfig {
  jsUrl: string
  jsHash: string
  wasmUrl: string
  wasmHash: string
}

export interface ReadyElectionArtifactsConfig extends ElectionCryptoArtifactsConfig {
  status: 'ready'
  voteKeysBundleUrl: string
  voteKeysBundleHash: string
  cryptoCore: ReadyCryptoCoreArtifactsConfig
  relayerUrl: string
  bundleVersion: string
  preparedAt: string
  buildError: null
  specId: string
}

export interface ReadyElectionPublicArtifactsConfig
  extends SharedElectionPublicArtifactsConfig<ProtocolSpecVersion, ReadyCryptoCoreArtifactsConfig> {
  status: 'ready'
  preparedAt: string
  buildError: null
  specId: string
  artifactIntegrity?: CryptoArtifactIntegrity | null
}

export type DkgStatusSummary = SharedDkgStatusSummary

export interface ElectionResponse {
  portalElectionId: string
  protocolElectionId: string
  title: string
  description: string | null
  options: string[]
  openTime: string
  closeTime: string
  state: ElectionState
  effectiveState: EffectiveElectionState
  effectiveStateReason: string | null
  tier: ElectionTier
  votesCount: number
  rosterCount: number
  registeredVotersCount: number
  results: Record<string, number> | null
  merkleRoot: string | null
  snapshotHash: string | null
  censusSnapshotStatus: CensusSnapshotStatus
  artifactsConfig: ElectionArtifactsConfig | null
  onChainState: OnChainElectionState | null
  dkgStatus: DkgStatusSummary
  voterAccessConfig: VoterAccessConfig
  createdAt: string
  updatedAt: string
}

export type ElectionPublicBundle = SharedElectionPublicBundle<
  ElectionState,
  ReadyElectionPublicArtifactsConfig,
  ProtocolSpecVersion
>

// ──────────────────────────────────────────────────────────
// Auth — Providers
// ──────────────────────────────────────────────────────────

export type AuthProviderId = SharedAuthProviderId
export type AuthProviderAvailability = SharedAuthProviderAvailability

// ──────────────────────────────────────────────────────────
// Auth — JWT & Tokens
// ──────────────────────────────────────────────────────────

export interface JwtPayload {
  userId: string
  email: string
  sessionId: string
}

export interface AuthTokens {
  accessToken: string
  refreshToken: string
  accessTokenExpiresAt: string
  refreshTokenExpiresAt: string
}

export interface AuthResponse extends AuthTokens {
  user: {
    id: string
    email: string
    name: string | null
  }
  provider: AuthProviderId
}

// ──────────────────────────────────────────────────────────
// API responses
// ──────────────────────────────────────────────────────────

export interface ElectionSummary {
  portalElectionId: string
  title: string
  description: string | null
  state: ElectionState
  tier: ElectionTier
  options: string[]
  openTime: string
  closeTime: string
  votesCount: number
  rosterCount: number
  registeredVotersCount: number
  createdAt: string
}

export interface AdminElectionSummary extends ElectionSummary {
  isCreator: boolean
  paymentStatus: string | null
}

export interface VoterElectionSummary extends ElectionSummary {
  hasVoted: boolean
  votedAt: string | null
  results: Record<string, number> | null
}

export interface AuditorElectionSummary extends ElectionSummary {
  results: Record<string, number> | null
}

export interface DashboardResponse {
  asAdmin: AdminElectionSummary[]
  asVoter: VoterElectionSummary[]
  asAuditor: AuditorElectionSummary[]
}

// ──────────────────────────────────────────────────────────
// Audit
// ──────────────────────────────────────────────────────────

export type AuditRosterEntry = SharedAuditRosterEntry
export type AuditCensusSnapshot = SharedAuditCensusSnapshot
export type AuditOverview = SharedAuditOverview<ElectionResponse>
export type AuditRoster = SharedAuditRoster
export type AuditRegistrations = SharedAuditRegistrations
export type AuditCensus = SharedAuditCensus
export type AuditTally = SharedAuditTally<ElectionResponse['dkgStatus']>
export type AuditChain = SharedAuditChain
export type AuditChainLogVoteEvent = SharedAuditChainLogVoteEvent
export type AuditChainLogPartialEvent = SharedAuditChainLogPartialEvent
export type AuditChainLogTallyFinalizedEvent = SharedAuditChainLogTallyFinalizedEvent
export type AuditChainLogHeader = SharedAuditChainLogHeader
export type AuditChainLog = SharedAuditChainLog
export type AuditableElectionSummary = SharedAuditableElectionSummary
export type AuditableElectionsResponse = SharedAuditableElectionsResponse
export type AuditBundle = SharedAuditBundle<ElectionResponse, ElectionResponse['dkgStatus']>

export interface PlatformUserSummary {
  id: string
  email: string
  name: string | null
}

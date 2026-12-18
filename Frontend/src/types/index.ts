import {
  MAX_CANDIDATES,
  PROTOCOL_SPEC_VERSION as SHARED_PROTOCOL_SPEC_VERSION,
} from '../../../Shared/crypto/protocol.js'
import {
  AUTH_PROVIDER_IDS,
  CENSUS_SNAPSHOT_STATES,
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
  ElectionRole as SharedElectionRole,
  ElectionState as SharedElectionState,
  ElectionTier as SharedElectionTier,
  EffectiveElectionState as SharedEffectiveElectionState,
  CensusSnapshotAnchor as SharedCensusSnapshotAnchor,
  CensusSnapshotStatus as SharedCensusSnapshotStatus,
  DkgStatusSummary as SharedDkgStatusSummary,
  OnChainElectionState as SharedOnChainElectionState,
  RegisterCommitmentResponse as SharedRegisterCommitmentResponse,
  RegistrationAccessResponse as SharedRegistrationAccessResponse,
  RelayerVoteAcceptance as SharedRelayerVoteAcceptance,
  RelayerVoteStatus as SharedRelayerVoteStatus,
  RelayerVoteStatusResponse as SharedRelayerVoteStatusResponse,
  VoterAccessConfig as SharedVoterAccessConfig,
  VoterAccessMode as SharedVoterAccessMode,
  VoteSubmissionPayload as SharedVoteSubmissionPayload,
  VoteReceipt as SharedVoteReceipt,
} from '../../../Shared/crypto/contracts.js'
import type {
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
import type {
  FrozenCensusSnapshot as CryptoCoreFrozenCensusSnapshot,
  MerklePathBundle as CryptoCoreMerklePathBundle,
  MerklePathSibling as CryptoCoreMerklePathSibling,
  ResolvedCryptoCoreArtifacts as CryptoCoreResolvedCryptoCoreArtifacts,
  VoteCiphertext as CryptoCoreVoteCiphertext,
  VoteCiphertextPoint as CryptoCoreVoteCiphertextPoint,
} from 'crypto-core/web'

// ──────────────────────────────────────────────────────────
// Election
// ──────────────────────────────────────────────────────────

export { AUTH_PROVIDER_IDS, CENSUS_SNAPSHOT_STATES, EFFECTIVE_ELECTION_STATES, ELECTION_ROLES, ELECTION_STATES, ELECTION_TIERS, VOTER_ACCESS_MODES }

export type ElectionState = SharedElectionState
export type ElectionTier = SharedElectionTier
export type ElectionRole = SharedElectionRole
export type VoterAccessMode = SharedVoterAccessMode
export type EffectiveElectionState = SharedEffectiveElectionState
export type CensusSnapshotAnchor = SharedCensusSnapshotAnchor
export type CensusSnapshotStatus = SharedCensusSnapshotStatus
export type OnChainElectionState = SharedOnChainElectionState

export const PROTOCOL_SPEC_VERSION = SHARED_PROTOCOL_SPEC_VERSION
export type ProtocolSpecVersion = typeof PROTOCOL_SPEC_VERSION

export type VoterAccessConfig = SharedVoterAccessConfig

export interface ElectionArtifactsConfig {
  status?: 'pending' | 'ready' | 'failed' | null
  specVersion?: ProtocolSpecVersion | null
  candidateCount?: number | null
  merkleTreeDepth?: number | null
  merkleTreeCapacity?: number | null
  votesPerVoter?: number | null
  voteKeysBundleUrl?: string | null
  voteKeysBundleHash?: string | null
  cryptoCore?: CryptoCoreArtifactsConfig | null
  relayerUrl?: string | null
  bundleVersion?: string | null
  tallyPublicKey?: string | null
  preparedAt?: string | null
  buildError?: string | null
  specId?: string | null
  [key: string]: unknown
}

export interface CryptoCoreArtifactsConfig {
  jsUrl?: string | null
  jsHash?: string | null
  wasmUrl?: string | null
  wasmHash?: string | null
}

export type ResolvedCryptoCoreArtifacts = CryptoCoreResolvedCryptoCoreArtifacts

// ──────────────────────────────────────────────────────────
// Auth — Providers
// ──────────────────────────────────────────────────────────

export type AuthProviderId = SharedAuthProviderId
export type AuthProviderAvailability = SharedAuthProviderAvailability

// ──────────────────────────────────────────────────────────
// Auth (matches backend AuthResponse)
// ──────────────────────────────────────────────────────────

export interface AuthResponse {
  accessToken: string
  refreshToken: string
  accessTokenExpiresAt: string
  refreshTokenExpiresAt: string
  user: {
    id: string
    email: string
    name: string | null
  }
  provider: AuthProviderId
}

// ──────────────────────────────────────────────────────────
// User profile (GET /api/auth/me)
// ──────────────────────────────────────────────────────────

export interface UserProfile {
  id: string
  email: string
  name: string | null
  createdAt: string
}

// ──────────────────────────────────────────────────────────
// Dashboard (GET /api/dashboard/my-elections)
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
// Elections (POST /api/elections — create response)
// ──────────────────────────────────────────────────────────

export type DkgStatusSummary = SharedDkgStatusSummary

export interface Election {
  portalElectionId: string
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

export interface CreateElectionInput {
  title: string
  description?: string
  options: string[]
  openTime: string
  closeTime: string
  voterAccessConfig: VoterAccessConfig
}

// ──────────────────────────────────────────────────────────
// Roles (GET /api/elections/:id/admins, /auditors, /voters)
// ──────────────────────────────────────────────────────────

export interface RoleUser {
  userId: string
  email: string
  name: string | null
  role: ElectionRole
  isCreator?: boolean
  hasVoted?: boolean
  votedAt?: string | null
  voteReceiptHash?: string | null
  createdAt: string
}

export interface PlatformUserSummary {
  id: string
  email: string
  name: string | null
}

export interface CensusUploadResponse {
  inserted: number
  rows: number
  format: 'user;code'
}

/** Response from CA: POST /api/elections/:id/registration-access */
export type RegistrationAccessResponse = SharedRegistrationAccessResponse
export type RegisterCommitmentResponse = SharedRegisterCommitmentResponse
export type ElectionPublicArtifactsConfig = SharedElectionPublicArtifactsConfig<
  ProtocolSpecVersion,
  ResolvedCryptoCoreArtifacts
>
export type ElectionPublicBundle = SharedElectionPublicBundle<
  ElectionState,
  ElectionPublicArtifactsConfig,
  ProtocolSpecVersion
>

// ──────────────────────────────────────────────────────────
// Voting protocol — CA transport and local cache
//
// These types define the data structures used during the
// voting flow (path fetch → vote submission → verification).
// The canonical proof and vote-packet semantics live in Circuit-ZK/crypto-core.
// ──────────────────────────────────────────────────────────

/** A sibling hash in a Merkle inclusion proof. */
export type MerklePathSibling = CryptoCoreMerklePathSibling

/**
 * Complete Merkle inclusion proof for a voter's commitment.
 * Derived locally from the published frozen census snapshot.
 */
export type MerklePathBundle = CryptoCoreMerklePathBundle
export type FrozenCensusSnapshot = CryptoCoreFrozenCensusSnapshot

/** Response from the batch Merkle paths endpoint. */
export interface BatchMerklePathsResponse {
  paths: Array<{
    commitment: string
    merkleRoot: string
    siblings: MerklePathSibling[]
    depth: number
  }>
  merkleRoot: string
}
export type VoteCiphertextPoint = CryptoCoreVoteCiphertextPoint
export type VoteCiphertext = CryptoCoreVoteCiphertext
export type VoteSubmissionPayload = SharedVoteSubmissionPayload

/**
 * Receipt returned by the CA/Relayer after a vote is accepted.
 * Stored locally in IndexedDB for later verification.
 */
export type VoteReceipt = SharedVoteReceipt

/**
 * Auditable acceptance envelope returned by the relayer after
 * broadcasting a vote. `acceptedAt` is stamped server-side so
 * the receipt is reproducible without relying on browser time.
 */
export type RelayerVoteAcceptance = SharedRelayerVoteAcceptance
export type RelayerVoteStatus = SharedRelayerVoteStatus
export type RelayerVoteStatusResponse = SharedRelayerVoteStatusResponse

// ──────────────────────────────────────────────────────────
// Audit
// ──────────────────────────────────────────────────────────

export type AuditRosterEntry = SharedAuditRosterEntry
export type AuditChainResponse = SharedAuditChain
export type AuditCensusSnapshot = SharedAuditCensusSnapshot
export type AuditOverviewResponse = SharedAuditOverview<Election>
export type AuditRosterResponse = SharedAuditRoster
export type AuditRegistrationsResponse = SharedAuditRegistrations
export type AuditCensusResponse = SharedAuditCensus
export type AuditTallyResponse = SharedAuditTally<DkgStatusSummary>
export type AuditChainLogVoteEvent = SharedAuditChainLogVoteEvent
export type AuditChainLogPartialEvent = SharedAuditChainLogPartialEvent
export type AuditChainLogTallyFinalizedEvent = SharedAuditChainLogTallyFinalizedEvent
export type AuditChainLogHeader = SharedAuditChainLogHeader
export type AuditChainLogResponse = SharedAuditChainLog
export type AuditBundleResponse = SharedAuditBundle<Election, DkgStatusSummary>

// ──────────────────────────────────────────────────────────
// Validation constants (Plan 12 — security)
// ──────────────────────────────────────────────────────────

export const VALIDATION = {
  TITLE_MAX_LENGTH: 500,
  DESCRIPTION_MAX_LENGTH: 2000,
  OPTION_MAX_LENGTH: 120,
  OPTIONS_MIN: 2,
  OPTIONS_MAX: MAX_CANDIDATES,
  PIN_MIN_LENGTH: 6,
  CSV_MAX_SIZE_BYTES: 10 * 1024 * 1024, // 10 MB
  VOTER_EMAIL_MAX_LENGTH: 254,
  VOTER_CODE_LENGTH: 6,
} as const

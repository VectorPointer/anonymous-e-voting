export type ProtocolSpecVersion = typeof import('./protocol.js').PROTOCOL_SPEC_VERSION

export const ELECTION_STATES: readonly ['SETUP', 'REGISTRATION', 'VOTING', 'TALLYING', 'CLOSED']
export type ElectionState = (typeof ELECTION_STATES)[number]

export const EFFECTIVE_ELECTION_STATES: readonly ['SETUP', 'REGISTRATION', 'VOTING', 'TALLYING', 'CLOSED', 'CONFIGURING', 'SCHEDULED']
export type EffectiveElectionState = (typeof EFFECTIVE_ELECTION_STATES)[number]

export const ELECTION_TIERS: readonly ['free', 'premium']
export type ElectionTier = (typeof ELECTION_TIERS)[number]

export const CHAIN_TIERS: readonly ['free', 'premium']
export type ChainTier = (typeof CHAIN_TIERS)[number]

export const CHAIN_PROFILES: readonly ['shared', 'dedicated']
export type ChainProfile = (typeof CHAIN_PROFILES)[number]

/** UUID of the election as a portal/business object. */
export type PortalElectionId = string

/** 0x-prefixed 32-byte field element used by crypto-core, circuits, contracts and relayer. */
export type ProtocolElectionId = string

export const CENSUS_SNAPSHOT_STATES: readonly ['UNFROZEN', 'FROZEN_UNANCHORED', 'ANCHORED', 'INVALID']
export type CensusSnapshotState = (typeof CENSUS_SNAPSHOT_STATES)[number]

export const ELECTION_ROLES: readonly ['ADMIN', 'VOTER', 'AUDITOR']
export type ElectionRole = (typeof ELECTION_ROLES)[number]

export const VOTER_ACCESS_MODES: readonly ['csv-upload']
export type VoterAccessMode = (typeof VOTER_ACCESS_MODES)[number]

export const AUTH_PROVIDER_IDS: readonly ['password', 'google']
export type AuthProviderId = (typeof AUTH_PROVIDER_IDS)[number]

export interface VoterAccessConfig {
  mode: VoterAccessMode
}

export interface AuthProviderAvailability {
  id: AuthProviderId
  enabled: boolean
  label: string
}

export interface DkgTrusteeSummary {
  trusteeId: string
  trusteeIndex: number
  operationalPublicKey: string
}

export interface DkgStatusSummary {
  imported: boolean
  ceremonyId: string | null
  threshold: number | null
  trusteeCount: number | null
  tallyPublicKey: string | null
  artifactHash: string | null
  completedAt: string | null
  importedAt: string | null
  trustees: DkgTrusteeSummary[] | null
}

export interface CensusSnapshotAnchor {
  electionContract: string
  verifierContract: string
  chainId: string
  merkleRoot: string
  snapshotHash: string
  blockNumber: number
  blockHash: string
  txHash: string
  verifiedAt: string
}

export interface CensusSnapshotStatus {
  state: CensusSnapshotState
  frozen: boolean
  anchored: boolean
  reason: string | null
  anchor: CensusSnapshotAnchor | null
}

export interface ElectionDeploymentInfo {
  blockNumber: number
  blockHash: string
  txHash: string
  deployer: string
  verifierKind: string | null
  deployedAt: string
}

export interface OnChainElectionState {
  chainRef: string
  chainId: string
  electionContract: string
  verifierContract: string
  snapshotAnchor: CensusSnapshotAnchor
  deployment: ElectionDeploymentInfo
  importedAt: string
  importedBy: string | null
}

export interface ResolvedCryptoCoreArtifacts {
  jsUrl: string
  jsHash: string
  wasmUrl: string
  wasmHash: string
}

export interface ElectionPublicArtifactsConfig<
  SpecVersion extends string = ProtocolSpecVersion,
  CryptoCoreArtifacts extends ResolvedCryptoCoreArtifacts = ResolvedCryptoCoreArtifacts,
> {
  specVersion: SpecVersion
  candidateCount: number
  merkleTreeDepth: number
  merkleTreeCapacity: number
  votesPerVoter: number
  voteKeysBundleUrl: string
  voteKeysBundleHash: string
  cryptoCore: CryptoCoreArtifacts
  verifierContract: string
  electionContract: string
  chainId: string
  relayerUrl: string
  bundleVersion: string
  tallyPublicKey?: string | null
}

export interface ElectionPublicBundle<
  State extends string = string,
  ArtifactsConfig extends ElectionPublicArtifactsConfig = ElectionPublicArtifactsConfig,
  SpecVersion extends string = ProtocolSpecVersion,
> {
  specVersion: SpecVersion
  portalElectionId: PortalElectionId
  state: State
  title: string
  options: string[]
  openTime: string
  closeTime: string
  candidateCount: number
  votesPerVoter: number
  merkleTreeDepth: number
  merkleTreeCapacity: number
  merkleRoot: string | null
  snapshotHash: string | null
  snapshotUrl: string | null
  tallyPublicKey: string | null
  artifactsConfig: ArtifactsConfig
  relayerUrl: string
  bundleHash: string
  bundleSignatureEd25519: string | null
}

export interface RegistrationAccessResponse {
  registrationToken: string
  registrationTokenExpiresAt: string
}

export interface RegisterCommitmentResponse {
  commitment: string
  acceptedAt: string
  signature: string | null
}

// ──────────────────────────────────────────────────────────
// Frontend <-> Relayer: canonical VotePacket transport
//
// This is the single public contract between the voter client
// and the relayer. Any additional encoding required by the
// on-chain layer is an internal detail of the relayer, not
// part of this contract (see docs/reference/naming.md §3.9).
// ──────────────────────────────────────────────────────────

export interface VoteCiphertextPoint {
  x: string
  y: string
}

export interface VoteCiphertext {
  R: VoteCiphertextPoint
  C: VoteCiphertextPoint
}

export interface VoteSubmissionPayload<SpecVersion extends string = ProtocolSpecVersion> {
  specVersion: SpecVersion
  /** UUID of the portal election — used for routing and DB storage. */
  portalElectionId: PortalElectionId
  merkleRoot: string
  nullifier: string
  tallyPublicKey: string
  ciphertexts: VoteCiphertext[]
  zkProof: string
}

/**
 * Auditable acceptance receipt returned by the relayer after a
 * vote is accepted into the durable outbox. `acceptedAt` is stamped
 * by the relayer (not the browser) so the receipt is reproducible
 * from server-side ground truth.
 *
 * The `signature` envelope is mandatory. Its value is computed over a
 * canonical JSON encoding of {receiptId, acceptedAt, portalElectionId,
 * nullifier} using HMAC-SHA256. `txHash` is nullable until the
 * asynchronous relayer worker signs and broadcasts the transaction.
 */
export interface RelayerReceiptSignature {
  algorithm: 'HMAC-SHA256'
  value: string
}

export interface RelayerVoteAcceptance {
  receiptId: string
  txHash: string | null
  acceptedAt: string
  portalElectionId: PortalElectionId
  nullifier: string
  signature: RelayerReceiptSignature
}

export type RelayerVoteStatus = 'pending' | 'confirmed' | 'reverted'

export interface RelayerVoteStatusResponse {
  receiptId: string
  txHash: string | null
  acceptedAt: string
  portalElectionId: PortalElectionId
  nullifier: string
  status: RelayerVoteStatus
  blockNumber: number | null
  error: string | null
}

export interface VoteReceipt extends RelayerVoteAcceptance {
  portalElectionId: PortalElectionId
  merkleRoot: string
}

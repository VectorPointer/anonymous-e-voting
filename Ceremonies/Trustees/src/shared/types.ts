import type {
  CeremonyTrusteeDefinition,
  TrusteeCeremonyTranscript,
  TrusteeInfo,
} from '../../../../Shared/crypto/dkg-contracts.js'

/** DKG ceremony round identifiers */
export enum CeremonyRound {
  WAITING = 0,
  COMMITMENTS = 1,
  SHARES = 2,
  VERIFICATION = 3,
  COMPLETE = 4,
  ABORTED = -1,
}

/** Trustee registration entry within a session */
export interface TrusteeRegistration {
  trusteeId: string
  trusteeIndex: number
  operationalPublicKey: Uint8Array
  operationalPublicKeyHex: string
}

/** Per-trustee state during the ceremony */
export interface TrusteeSessionState {
  expected: CeremonyTrusteeDefinition
  registration: TrusteeRegistration | null
  remoteIp: string | null
  connected: boolean
  commitmentsReceived: boolean
  sharesReceived: Set<string> // set of trusteeIds from whom shares were received
  shareAcksReceived: Set<string>
}

/** Relay server session state */
export interface RelaySessionState {
  sessionId: string
  ceremonyId: string
  protocolElectionId: string
  threshold: number
  trusteeCount: number
  trusteeDefinitions: CeremonyTrusteeDefinition[]
  currentRound: CeremonyRound
  trustees: Map<string, TrusteeSessionState>
  commitmentMessages: Map<string, CommitmentPayload>
  transcript: TranscriptEntry[]
  transcriptHash: string | null
  completedAt: string | null
}

/** Commitment payload broadcast by a trustee */
export interface CommitmentPayload {
  trusteeId: string
  trusteeIndex: number
  commitmentsHex: string[]
}

/** Encrypted share payload sent to a specific trustee */
export interface EncryptedSharePayload {
  fromTrusteeId: string
  fromTrusteeIndex: number
  encryptedShareHex: string
}

export interface JoinSessionPayload {
  trusteeIndex: number
  operationalPublicKeyHex: string
}

export interface SessionStartPayload {
  threshold: number
  trusteeCount: number
  trustees: TrusteeInfo[]
}

export interface ShareAckPayload {
  verifiedShareSenders: string[]
}

export interface CeremonyCompletePayload {
  status: 'success'
  transcriptHash: string
}

/** Transcript entry for audit */
export interface TranscriptEntry {
  round: number
  kind: string
  senderId: string
  recipientId: string | null
  timestamp: string
  payloadHash: string
}

export interface CeremonyStateSnapshot {
  round: CeremonyRound
  polynomialCoefficientsHex: string | null
  ownCommitments: CommitmentPayload | null
  peerRegistrations: TrusteeInfo[]
  receivedCommitments: CommitmentPayload[]
  receivedShares: Array<{
    trusteeId: string
    shareHex: string
  }>
}

export interface TrusteeRuntimeCheckpoint {
  ceremonyId: string
  protocolElectionId: string
  trusteeId: string
  trusteeIndex: number
  threshold: number
  trusteeCount: number
  operationalSecretKeyHex: string
  operationalPublicKeyHex: string
  shareAckSent: boolean
  transcriptHash: string | null
  ceremony: CeremonyStateSnapshot
  updatedAt: string
}

export interface RelaySessionSnapshot {
  sessionId: string
  ceremonyId: string
  protocolElectionId: string
  threshold: number
  trusteeCount: number
  currentRound: CeremonyRound
  transcriptHash: string | null
  completedAt: string | null
  trustees: Array<{
    trusteeId: string
    trusteeIndex: number
    allowedIps: string[]
    connected: boolean
    remoteIp: string | null
    operationalPublicKeyHex: string | null
    commitmentsReceived: boolean
    sharesReceived: string[]
    shareAcksReceived: string[]
  }>
  transcriptEntries: TranscriptEntry[]
  updatedAt: string
}

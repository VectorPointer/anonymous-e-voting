export declare const DKG_SPEC_VERSION: '1'
export declare const DKG_SHARE_BYTES: 32
export declare const DKG_POINT_BYTES: 64
export declare const DKG_ENCRYPTED_SHARE_BYTES: 80

export interface CeremonyTrusteeDefinition {
  trusteeId: string
  trusteeIndex: number
  allowedIps: string[]
}

export interface TrusteeCeremonyConfig {
  specVersion: string
  ceremonyId: string
  protocolElectionId: string
  threshold: number
  trusteeCount: number
  trustees: CeremonyTrusteeDefinition[]
}

export interface TrusteeInfo {
  trusteeId: string
  trusteeIndex: number
  operationalPublicKey: string
}

export interface TrusteeRelayEnvelope {
  sessionId: string
  round: number
  messageId: string
  senderId: string
  recipientId: string | null
  kind: EnvelopeKind
  payload: Record<string, unknown>
  signature: string | null
  timestamp: string
}

export type EnvelopeKind =
  | 'JOIN_SESSION'
  | 'SESSION_START'
  | 'SESSION_ABORT'
  | 'VSS_COMMITMENT'
  | 'ENCRYPTED_SHARE'
  | 'SHARE_ACK'
  | 'CEREMONY_COMPLETE'

export declare const ENVELOPE_KINDS: EnvelopeKind[]

export interface TrusteePublicArtifact {
  specVersion: string
  protocolElectionId: string
  ceremonyId: string
  threshold: number
  trusteeCount: number
  trustees: TrusteeInfo[]
  commitments: Array<{
    trusteeId: string
    trusteeIndex: number
    values: string[]
  }>
  tallyPublicKey: string
  transcriptHash: string | null
  completedAt: string
  artifactHash: string
}

export interface TrusteeLocalSecretArtifact {
  specVersion: string
  ceremonyId: string
  protocolElectionId: string
  trusteeId: string
  trusteeIndex: number
  localSecretShare: string
  operationalPublicKey: string | null
  createdAt: string
}

export interface CeremonyTranscriptRound {
  round: number
  messages: TrusteeRelayEnvelope[]
}

export interface TrusteeCeremonyTranscript {
  specVersion: string
  ceremonyId: string
  protocolElectionId: string
  config: TrusteeCeremonyConfig | null
  rounds: CeremonyTranscriptRound[]
  result: {
    tallyPublicKey: string
    trustees: TrusteeInfo[]
  } | null
  completedAt: string
  transcriptHash: string
}

export declare function buildCeremonyConfig(input: {
  ceremonyId: string
  protocolElectionId: string
  threshold: number
  trustees: CeremonyTrusteeDefinition[]
  skipIpAuth?: boolean
}): TrusteeCeremonyConfig

export declare function buildTrusteePublicArtifact(input: {
  specVersion?: string
  protocolElectionId: string
  ceremonyId: string
  threshold: number
  trusteeCount: number
  trustees: TrusteeInfo[]
  commitments?: Array<{ trusteeId: string; trusteeIndex: number; values: string[] }>
  tallyPublicKey: string
  transcriptHash?: string | null
  completedAt?: string
}): TrusteePublicArtifact

export declare function buildTrusteeLocalSecretArtifact(input: {
  ceremonyId: string
  protocolElectionId: string
  trusteeId: string
  trusteeIndex: number
  localSecretShare: string
  operationalPublicKey?: string | null
}): TrusteeLocalSecretArtifact

export declare function buildCeremonyTranscript(input: {
  ceremonyId: string
  protocolElectionId: string
  config?: TrusteeCeremonyConfig | null
  rounds?: CeremonyTranscriptRound[]
  result?: { tallyPublicKey: string; trustees: TrusteeInfo[] } | null
}): TrusteeCeremonyTranscript

export declare function bytesToHex(bytes: Uint8Array): string
export declare function hexToBytes(hex: string): Buffer

export declare const TALLY_SPEC_VERSION: '1'
export declare const PARTIAL_DECRYPTION_BYTES: 64
export declare const SHARE_CORRECTNESS_PROOF_BYTES: 128

export interface TallyTrusteeInfo {
  trusteeId: string
  trusteeIndex: number
  operationalPublicKey: string
  allowedIps: string[]
}

export interface TallySessionConfig {
  specVersion: string
  tallyId: string
  protocolElectionId: string
  ceremonyId: string
  threshold: number
  trusteeCount: number
  trustees: TallyTrusteeInfo[]
  candidateCount: number
}

export type TallyEnvelopeKind =
  | 'TALLY_JOIN'
  | 'TALLY_START'
  | 'TALLY_ABORT'
  | 'PARTIAL_DECRYPTION'
  | 'DECRYPTION_ACK'
  | 'TALLY_COMPLETE'

export declare const TALLY_ENVELOPE_KINDS: TallyEnvelopeKind[]

export interface TallyRelayEnvelope {
  sessionId: string
  round: number
  messageId: string
  senderId: string
  recipientId: string | null
  kind: TallyEnvelopeKind
  payload: Record<string, unknown>
  timestamp: string
}

export interface TallyJoinPayload {
  trusteeIndex: number
  operationalPublicKeyHex: string
}

export interface TallyStartPayload {
  protocolElectionId: string
  candidateCount: number
  aggregatedCiphertextsHex: string[]
  tallyPublicKey: string
  threshold: number
  trusteeCount: number
  maxVoters: number
  trustees: Array<{
    trusteeId: string
    trusteeIndex: number
    operationalPublicKey: string
  }>
}

export interface PartialDecryptionEntry {
  candidateIndex: number
  partialDecryptionHex: string
  shareCorrectnessProofHex: string
}

export interface PartialDecryptionPayload {
  trusteeId: string
  trusteeIndex: number
  decryptions: PartialDecryptionEntry[]
}

export interface TallyCompletePayload {
  status: 'success'
  resultHash: string
  tallyHash: string
  participatingTrustees: number
}

export interface TallyAbortPayload {
  reason: string
}

export interface TallySessionSnapshot {
  tallyId: string
  protocolElectionId: string
  ceremonyId: string
  threshold: number
  trusteeCount: number
  candidateCount: number
  currentRound: number
  tallyPublicKey: string
  participatingTrusteeIds: string[]
  completedAt: string | null
  resultHash: string | null
  updatedAt: string
}

export interface TallyResult {
  protocolElectionId: string
  tallyId: string
  candidateCount: number
  votes: bigint[]
  totalVotes: bigint
  threshold: number
  requiredTrustees: number
  participatingTrustees: number
  completedAt: string
  resultHash: string
}

export interface TallyPublicArtifact {
  specVersion: string
  protocolElectionId: string
  tallyId: string
  ceremonyId: string
  candidateCount: number
  threshold: number
  trusteeCount: number
  trustees: TallyTrusteeInfo[]
  tallyPublicKey: string
  partialDecryptions: Array<{
    trusteeId: string
    trusteeIndex: number
    candidateIndex: number
    partialDecryptionHex: string
    shareCorrectnessProofHex: string
  }>
  completedAt: string
  artifactHash: string
}

export declare function buildTallySessionConfig(input: {
  tallyId: string
  protocolElectionId: string
  ceremonyId: string
  threshold: number
  trustees: TallyTrusteeInfo[]
  candidateCount: number
}): TallySessionConfig

export declare function buildTallyPublicArtifact(input: {
  specVersion?: string
  protocolElectionId: string
  tallyId: string
  ceremonyId: string
  candidateCount: number
  threshold: number
  trusteeCount: number
  trustees: TallyTrusteeInfo[]
  tallyPublicKey: string
  partialDecryptions?: TallyPublicArtifact['partialDecryptions']
  completedAt?: string
}): TallyPublicArtifact

export declare function buildTallyResult(input: {
  protocolElectionId: string
  tallyId: string
  candidateCount: number
  votes: bigint[]
  threshold: number
  requiredTrustees: number
  participatingTrustees: number
  completedAt?: string
}): TallyResult

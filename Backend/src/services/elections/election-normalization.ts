import { BadRequestError } from '../../lib/errors.js'
import { deriveProtocolElectionId, normalizeHex } from '../../../../Shared/crypto/hex.js'
import {
  FIXED_MERKLE_TREE_CAPACITY,
  FIXED_MERKLE_TREE_DEPTH,
  FIXED_VOTES_PER_VOTER,
  MAX_CANDIDATES,
} from '../../../../Shared/crypto/protocol.js'
import { buildTallyResult, TALLY_SPEC_VERSION } from '../../../../Shared/crypto/tally-contracts.js'
import type { ElectionArtifactsConfig, ReadyElectionArtifactsConfig, VoterAccessConfig } from '../../types/index.js'

const ON_CHAIN_ARTIFACT_KEYS = ['electionContract', 'verifierContract', 'chainId', 'snapshotAnchor', 'deployment'] as const

export { deriveProtocolElectionId }

export function normalizeAssetRef(value: string, label: string): string {
  const trimmed = value.trim()
  if (/^https?:\/\//.test(trimmed)) {
    return trimmed
  }

  if (!trimmed.startsWith('/')) {
    throw new BadRequestError(`${label} must be an absolute URL or a root-relative path`)
  }

  return trimmed
}

export function normalizeOptions(options: string[]): string[] {
  const normalized = options.map((option) => option.trim()).filter(Boolean)

  if (normalized.length < 2) {
    throw new BadRequestError('At least 2 non-empty options are required')
  }

  if (normalized.length > MAX_CANDIDATES) {
    throw new BadRequestError(`At most ${MAX_CANDIDATES} options are supported by the fixed cryptographic ballot`)
  }

  const lowercased = normalized.map((option) => option.toLowerCase())
  const duplicates = lowercased.filter((option, index) => lowercased.indexOf(option) !== index)
  if (duplicates.length > 0) {
    const duplicateLabels = Array.from(new Set(
      normalized.filter((option, index) => lowercased.indexOf(option.toLowerCase()) !== index),
    ))
    throw new BadRequestError(`Each option must be unique. Repeated: ${duplicateLabels.join(', ')}`)
  }

  return normalized
}

export function normalizeVoterAccessConfig(): VoterAccessConfig {
  return { mode: 'csv-upload' }
}

export interface ImportedTallyResultInput {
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

export interface NormalizedImportedTallyResult {
  specVersion: typeof TALLY_SPEC_VERSION
  protocolElectionId: string
  tallyId: string
  candidateCount: number
  votes: bigint[]
  votesAsNumbers: number[]
  threshold: number
  requiredTrustees: number
  participatingTrustees: number
  completedAt: string
  totalVotes: bigint
  resultHash: string
}

function parseImportedVoteCount(value: number | string, index: number): bigint {
  if (typeof value === 'number') {
    if (!Number.isInteger(value) || value < 0) {
      throw new BadRequestError(`votes[${index}] must be a non-negative integer`)
    }

    return BigInt(value)
  }

  const trimmed = value.trim()
  if (!/^\d+$/.test(trimmed)) {
    throw new BadRequestError(`votes[${index}] must be a non-negative integer`) 
  }

  return BigInt(trimmed)
}

export function normalizeImportedTallyResult(
  input: ImportedTallyResultInput,
): NormalizedImportedTallyResult {
  if (input.specVersion !== TALLY_SPEC_VERSION) {
    throw new BadRequestError('Unsupported tally result specVersion')
  }

  const protocolElectionId = normalizeHex(input.protocolElectionId, 'tallyResult.protocolElectionId')
  const tallyId = input.tallyId.trim()
  if (!tallyId) {
    throw new BadRequestError('tallyResult.tallyId is required')
  }

  if (input.candidateCount !== MAX_CANDIDATES) {
    throw new BadRequestError(
      `tallyResult.candidateCount must equal the protocol fixed MAX_CANDIDATES (${MAX_CANDIDATES}), got ${input.candidateCount}`,
    )
  }

  if (!Number.isInteger(input.threshold) || input.threshold < 1) {
    throw new BadRequestError('tallyResult.threshold must be a positive integer')
  }

  if (!Number.isInteger(input.requiredTrustees) || input.requiredTrustees < input.threshold) {
    throw new BadRequestError('tallyResult.requiredTrustees must be greater than or equal to threshold')
  }

  if (!Number.isInteger(input.participatingTrustees) || input.participatingTrustees < input.requiredTrustees) {
    throw new BadRequestError('tallyResult.participatingTrustees must be greater than or equal to requiredTrustees')
  }

  const completedAt = new Date(input.completedAt)
  if (Number.isNaN(completedAt.getTime())) {
    throw new BadRequestError('tallyResult.completedAt must be a valid ISO date')
  }

  if (input.votes.length !== input.candidateCount) {
    throw new BadRequestError('tallyResult.votes length must match candidateCount')
  }

  const votes = input.votes.map((value, index) => parseImportedVoteCount(value, index))
  const votesAsNumbers = votes.map((value, index) => {
    if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
      throw new BadRequestError(`votes[${index}] exceeds Number.MAX_SAFE_INTEGER`)
    }

    return Number(value)
  })

  const canonicalResult = buildTallyResult({
    protocolElectionId,
    tallyId,
    candidateCount: input.candidateCount,
    votes,
    threshold: input.threshold,
    requiredTrustees: input.requiredTrustees,
    participatingTrustees: input.participatingTrustees,
    completedAt: completedAt.toISOString(),
  })

  const resultHash = normalizeHex(input.resultHash, 'tallyResult.resultHash')
  if (canonicalResult.resultHash !== resultHash) {
    throw new BadRequestError('Tally result hash does not match the canonical tally contents')
  }

  return {
    specVersion: TALLY_SPEC_VERSION,
    protocolElectionId,
    tallyId,
    candidateCount: input.candidateCount,
    votes,
    votesAsNumbers,
    threshold: input.threshold,
    requiredTrustees: input.requiredTrustees,
    participatingTrustees: input.participatingTrustees,
    completedAt: completedAt.toISOString(),
    totalVotes: canonicalResult.totalVotes,
    resultHash,
  }
}

export function normalizeStoredResults(
  expectedOptions: string[],
  rawResults: unknown,
): Record<string, number> {
  if (!rawResults || typeof rawResults !== 'object' || Array.isArray(rawResults)) {
    throw new BadRequestError('Tally results have not been synchronized yet')
  }

  const providedResults = rawResults as Record<string, unknown>
  const providedOptions = Object.keys(providedResults)
  const unexpectedOptions = providedOptions.filter((option) => !expectedOptions.includes(option))
  const missingOptions = expectedOptions.filter((option) => !providedOptions.includes(option))

  if (unexpectedOptions.length > 0 || missingOptions.length > 0) {
    throw new BadRequestError('Synchronized tally results are incomplete or invalid')
  }

  return Object.fromEntries(
    expectedOptions.map((option) => {
      const value = providedResults[option]
      if (!Number.isInteger(value) || Number(value) < 0) {
        throw new BadRequestError('Synchronized tally results must contain only non-negative integers')
      }
      return [option, Number(value)]
    }),
  ) as Record<string, number>
}

export function normalizeReadyArtifactsConfig(
  config: ElectionArtifactsConfig | null | undefined,
  optionCount: number,
): ReadyElectionArtifactsConfig | null {
  if (!config) {
    return null
  }

  if (config.status !== 'ready') {
    throw new BadRequestError('Election cryptographic artifacts are not ready yet')
  }

  if (!config.specVersion) {
    throw new BadRequestError('artifactsConfig.specVersion is required')
  }

  if (optionCount > MAX_CANDIDATES) {
    throw new BadRequestError(`options.length exceeds the fixed MAX_CANDIDATES (${MAX_CANDIDATES})`)
  }

  if (config.candidateCount !== MAX_CANDIDATES) {
    throw new BadRequestError(`artifactsConfig.candidateCount must equal fixed MAX_CANDIDATES (${MAX_CANDIDATES})`)
  }

  if (config.votesPerVoter !== FIXED_VOTES_PER_VOTER) {
    throw new BadRequestError(`artifactsConfig.votesPerVoter must be ${FIXED_VOTES_PER_VOTER} for the fixed ballot`)
  }

  if (config.merkleTreeDepth !== FIXED_MERKLE_TREE_DEPTH) {
    throw new BadRequestError(
      `artifactsConfig.merkleTreeDepth must equal fixed MERKLE_TREE_DEPTH (${FIXED_MERKLE_TREE_DEPTH})`,
    )
  }

  if (config.merkleTreeCapacity !== FIXED_MERKLE_TREE_CAPACITY) {
    throw new BadRequestError(
      `artifactsConfig.merkleTreeCapacity must equal fixed Merkle capacity (${FIXED_MERKLE_TREE_CAPACITY})`,
    )
  }

  if (!config.voteKeysBundleUrl || !config.voteKeysBundleHash) {
    throw new BadRequestError('artifactsConfig vote key artifacts are missing')
  }

  if (!config.cryptoCore.jsUrl || !config.cryptoCore.jsHash || !config.cryptoCore.wasmUrl || !config.cryptoCore.wasmHash) {
    throw new BadRequestError('artifactsConfig crypto-core artifacts are missing')
  }

  if (!config.relayerUrl) {
    throw new BadRequestError('artifactsConfig.relayerUrl is required')
  }

  if (!config.bundleVersion) {
    throw new BadRequestError('artifactsConfig.bundleVersion is required')
  }

  if (!config.preparedAt) {
    throw new BadRequestError('artifactsConfig.preparedAt is required')
  }

  if (!config.specId) {
    throw new BadRequestError('artifactsConfig.specId is required')
  }

  const legacyOnChainKeys = ON_CHAIN_ARTIFACT_KEYS.filter((key) => key in config)
  if (legacyOnChainKeys.length > 0) {
    throw new BadRequestError(`artifactsConfig must not contain on-chain fields: ${legacyOnChainKeys.join(', ')}`)
  }

  if (
    !config.artifactIntegrity
    || typeof config.artifactIntegrity.voteKeysCandidateCount !== 'number'
    || typeof config.artifactIntegrity.verifierPublicInputCount !== 'number'
  ) {
    throw new BadRequestError('artifactsConfig.artifactIntegrity is missing or malformed')
  }

  return {
    status: 'ready',
    specVersion: config.specVersion,
    candidateCount: config.candidateCount,
    merkleTreeDepth: config.merkleTreeDepth,
    merkleTreeCapacity: config.merkleTreeCapacity,
    votesPerVoter: config.votesPerVoter,
    voteKeysBundleUrl: normalizeAssetRef(config.voteKeysBundleUrl, 'artifactsConfig.voteKeysBundleUrl'),
    voteKeysBundleHash: normalizeHex(config.voteKeysBundleHash, 'artifactsConfig.voteKeysBundleHash'),
    cryptoCore: {
      jsUrl: normalizeAssetRef(config.cryptoCore.jsUrl, 'artifactsConfig.cryptoCore.jsUrl'),
      jsHash: normalizeHex(config.cryptoCore.jsHash, 'artifactsConfig.cryptoCore.jsHash'),
      wasmUrl: normalizeAssetRef(config.cryptoCore.wasmUrl, 'artifactsConfig.cryptoCore.wasmUrl'),
      wasmHash: normalizeHex(config.cryptoCore.wasmHash, 'artifactsConfig.cryptoCore.wasmHash'),
    },
    relayerUrl: normalizeAssetRef(config.relayerUrl, 'artifactsConfig.relayerUrl'),
    bundleVersion: config.bundleVersion,
    tallyPublicKey: config.tallyPublicKey?.trim() || null,
    preparedAt: config.preparedAt,
    buildError: null,
    specId: config.specId,
    artifactIntegrity: {
      voteKeysCandidateCount: config.artifactIntegrity.voteKeysCandidateCount,
      verifierPublicInputCount: config.artifactIntegrity.verifierPublicInputCount,
    },
  }
}

export function hasObjectShape(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

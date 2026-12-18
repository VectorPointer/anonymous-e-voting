import { sha256Hex, stableStringify } from './canonical-json.js'

export const TALLY_SPEC_VERSION = '1'
export const PARTIAL_DECRYPTION_BYTES = 64
export const SHARE_CORRECTNESS_PROOF_BYTES = 128

/**
 * Canonical envelope kinds for the Tally ceremony, mirroring the
 * DKG protocol:
 *
 *   trustee → router:
 *     TALLY_JOIN           : trustee registers on its dedicated socket
 *     PARTIAL_DECRYPTION   : trustee publishes its per-candidate
 *                            partial decryptions and correctness proofs
 *     DECRYPTION_ACK       : (optional) acknowledgement of broadcast
 *
 *   router → trustee:
 *     TALLY_START          : router publishes the aggregated ciphertexts
 *                            and the roster of participating trustees
 *     TALLY_ABORT          : fatal ceremony abort with reason
 *     TALLY_COMPLETE       : threshold reached, final result published
 */
export const TALLY_ENVELOPE_KINDS = [
  'TALLY_JOIN',
  'TALLY_START',
  'TALLY_ABORT',
  'PARTIAL_DECRYPTION',
  'DECRYPTION_ACK',
  'TALLY_COMPLETE',
]

export function buildTallySessionConfig({
  tallyId,
  protocolElectionId,
  ceremonyId,
  threshold,
  trustees,
  candidateCount,
}) {
  if (!tallyId || typeof tallyId !== 'string') {
    throw new Error('tallyId is required')
  }
  if (!protocolElectionId || typeof protocolElectionId !== 'string') {
    throw new Error('protocolElectionId is required')
  }
  if (!ceremonyId || typeof ceremonyId !== 'string') {
    throw new Error('ceremonyId is required')
  }
  if (!Number.isInteger(threshold) || threshold < 1) {
    throw new Error('threshold must be a positive integer')
  }
  if (!Number.isInteger(candidateCount) || candidateCount < 1) {
    throw new Error('candidateCount must be a positive integer')
  }
  if (!Array.isArray(trustees) || trustees.length === 0) {
    throw new Error('trustees must contain at least one entry')
  }

  const normalizedTrustees = trustees.map((trustee, index) => {
    if (!trustee || typeof trustee !== 'object') {
      throw new Error(`trustees[${index}] must be an object`)
    }

    const trusteeId = trustee.trusteeId
    const trusteeIndex = trustee.trusteeIndex
    if (typeof trusteeId !== 'string' || trusteeId.trim().length === 0) {
      throw new Error(`trustees[${index}].trusteeId must be a non-empty string`)
    }
    if (!Number.isInteger(trusteeIndex) || trusteeIndex < 1) {
      throw new Error(`trustees[${index}].trusteeIndex must be a positive integer`)
    }
    if (typeof trustee.operationalPublicKey !== 'string') {
      throw new Error(`trustees[${index}].operationalPublicKey must be a hex string`)
    }
    if (!Array.isArray(trustee.allowedIps) || trustee.allowedIps.length === 0) {
      throw new Error(`trustees[${index}].allowedIps must be a non-empty string array`)
    }

    return {
      trusteeId: trusteeId.trim(),
      trusteeIndex,
      operationalPublicKey: trustee.operationalPublicKey,
      allowedIps: trustee.allowedIps.map((ip, ipIndex) => {
        if (typeof ip !== 'string' || ip.trim().length === 0) {
          throw new Error(`trustees[${index}].allowedIps[${ipIndex}] must be a non-empty string`)
        }
        return ip.trim()
      }),
    }
  })

  if (normalizedTrustees.length < threshold) {
    throw new Error('trusteeCount must be >= threshold')
  }

  return {
    specVersion: TALLY_SPEC_VERSION,
    tallyId,
    protocolElectionId,
    ceremonyId,
    threshold,
    trusteeCount: normalizedTrustees.length,
    trustees: [...normalizedTrustees].sort((left, right) => left.trusteeIndex - right.trusteeIndex),
    candidateCount,
  }
}

export function buildTallyPublicArtifact({
  specVersion = TALLY_SPEC_VERSION,
  protocolElectionId,
  tallyId,
  ceremonyId,
  candidateCount,
  threshold,
  trusteeCount,
  trustees,
  tallyPublicKey,
  partialDecryptions,
  completedAt,
}) {
  if (!protocolElectionId) throw new Error('protocolElectionId is required')
  if (!tallyId) throw new Error('tallyId is required')
  if (!ceremonyId) throw new Error('ceremonyId is required')
  if (!Number.isInteger(candidateCount) || candidateCount < 1) {
    throw new Error('candidateCount must be a positive integer')
  }
  if (!Number.isInteger(threshold) || threshold < 1) {
    throw new Error('threshold must be a positive integer')
  }
  if (!Number.isInteger(trusteeCount) || trusteeCount < threshold) {
    throw new Error('trusteeCount must be >= threshold')
  }
  if (!Array.isArray(trustees) || trustees.length !== trusteeCount) {
    throw new Error('trustees must have exactly trusteeCount entries')
  }
  if (!tallyPublicKey || typeof tallyPublicKey !== 'string') {
    throw new Error('tallyPublicKey is required (hex)')
  }

  const artifact = {
    specVersion,
    protocolElectionId,
    tallyId,
    ceremonyId,
    candidateCount,
    threshold,
    trusteeCount,
    trustees,
    tallyPublicKey,
    partialDecryptions: partialDecryptions ?? [],
    completedAt: completedAt ?? new Date().toISOString(),
  }

  const canonicalPayload = stableStringify(artifact)
  artifact.artifactHash = sha256Hex(canonicalPayload)

  return artifact
}

export function buildTallyResult({
  protocolElectionId,
  tallyId,
  candidateCount,
  votes,
  threshold,
  requiredTrustees,
  participatingTrustees,
  completedAt,
}) {
  if (!protocolElectionId) throw new Error('protocolElectionId is required')
  if (!tallyId) throw new Error('tallyId is required')
  if (!Number.isInteger(candidateCount) || candidateCount < 1) {
    throw new Error('candidateCount must be a positive integer')
  }
  if (!Array.isArray(votes) || votes.length !== candidateCount) {
    throw new Error(`votes must have exactly ${candidateCount} entries`)
  }

  const totalVotes = votes.reduce((sum, v) => sum + BigInt(v), 0n)

  const result = {
    protocolElectionId,
    tallyId,
    candidateCount,
    votes,
    totalVotes,
    threshold,
    requiredTrustees,
    participatingTrustees,
    completedAt: completedAt ?? new Date().toISOString(),
    resultHash: '',
  }

  const canonicalPayload = stableStringify(result)
  result.resultHash = sha256Hex(canonicalPayload)

  return result
}

import { sha256Hex, stableStringify } from './canonical-json.js'

export const DKG_SPEC_VERSION = '1'
export const DKG_SHARE_BYTES = 32
export const DKG_POINT_BYTES = 64
export const DKG_ENCRYPTED_SHARE_BYTES = 80

function uniqueSorted(values, label) {
  if (!Array.isArray(values) || values.length === 0) {
    throw new Error(`${label} must contain at least one entry`)
  }

  const normalized = values.map((value, index) => {
    if (typeof value !== 'string' || value.trim().length === 0) {
      throw new Error(`${label}[${index}] must be a non-empty string`)
    }

    return value.trim()
  })

  const unique = Array.from(new Set(normalized))
  if (unique.length !== normalized.length) {
    throw new Error(`${label} contains duplicate entries`)
  }

  return unique.sort()
}

// ── Ceremony Config ──────────────────────────────────────────────────────────

export function buildCeremonyConfig({
  ceremonyId,
  protocolElectionId,
  threshold,
  trustees,
  skipIpAuth = false,
}) {
  if (!ceremonyId || typeof ceremonyId !== 'string') {
    throw new Error('ceremonyId is required')
  }
  if (!protocolElectionId || typeof protocolElectionId !== 'string') {
    throw new Error('protocolElectionId is required')
  }
  if (!Number.isInteger(threshold) || threshold < 1) {
    throw new Error('threshold must be a positive integer')
  }
  if (!Array.isArray(trustees) || trustees.length === 0) {
    throw new Error('trustees must contain at least one entry')
  }

  const trusteeIds = new Set()
  const trusteeIndexes = new Set()
  const allAllowedIps = new Set()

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

    const normalizedAllowedIps = skipIpAuth ? [] : uniqueSorted(trustee.allowedIps, `trustees[${index}].allowedIps`)
    const normalizedId = trusteeId.trim()

    if (trusteeIds.has(normalizedId)) {
      throw new Error(`duplicate trusteeId: ${normalizedId}`)
    }
    if (trusteeIndexes.has(trusteeIndex)) {
      throw new Error(`duplicate trusteeIndex: ${trusteeIndex}`)
    }

    if (!skipIpAuth) {
      for (const allowedIp of normalizedAllowedIps) {
        if (allAllowedIps.has(allowedIp)) {
          throw new Error(`duplicate allowedIp across trustees: ${allowedIp}`)
        }
        allAllowedIps.add(allowedIp)
      }
    }

    trusteeIds.add(normalizedId)
    trusteeIndexes.add(trusteeIndex)

    return {
      trusteeId: normalizedId,
      trusteeIndex,
      allowedIps: normalizedAllowedIps,
    }
  })

  if (normalizedTrustees.length < threshold) {
    throw new Error('trusteeCount must be >= threshold')
  }

  return {
    specVersion: DKG_SPEC_VERSION,
    ceremonyId,
    protocolElectionId,
    threshold,
    trusteeCount: normalizedTrustees.length,
    trustees: [...normalizedTrustees].sort((left, right) => left.trusteeIndex - right.trusteeIndex),
  }
}

// ── Relay Envelope ───────────────────────────────────────────────────────────

export const ENVELOPE_KINDS = [
  'JOIN_SESSION',
  'SESSION_START',
  'SESSION_ABORT',
  'VSS_COMMITMENT',
  'ENCRYPTED_SHARE',
  'SHARE_ACK',
  'CEREMONY_COMPLETE',
]

// ── Public Artifact ──────────────────────────────────────────────────────────

export function buildTrusteePublicArtifact({
  specVersion = DKG_SPEC_VERSION,
  protocolElectionId,
  ceremonyId,
  threshold,
  trusteeCount,
  trustees,
  commitments,
  tallyPublicKey,
  transcriptHash,
  completedAt,
}) {
  if (!protocolElectionId) throw new Error('protocolElectionId is required')
  if (!ceremonyId) throw new Error('ceremonyId is required')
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
    ceremonyId,
    threshold,
    trusteeCount,
    trustees,
    commitments: commitments ?? [],
    tallyPublicKey,
    transcriptHash: transcriptHash ?? null,
    completedAt: completedAt ?? new Date().toISOString(),
  }

  const canonicalPayload = stableStringify(artifact)
  artifact.artifactHash = sha256Hex(canonicalPayload)

  return artifact
}

// ── Local Secret Artifact ────────────────────────────────────────────────────

export function buildTrusteeLocalSecretArtifact({
  ceremonyId,
  protocolElectionId,
  trusteeId,
  trusteeIndex,
  localSecretShare,
  operationalPublicKey,
}) {
  if (!ceremonyId) throw new Error('ceremonyId is required')
  if (!protocolElectionId) throw new Error('protocolElectionId is required')
  if (!trusteeId) throw new Error('trusteeId is required')
  if (!Number.isInteger(trusteeIndex) || trusteeIndex < 1) {
    throw new Error('trusteeIndex must be >= 1')
  }
  if (!localSecretShare) throw new Error('localSecretShare is required')

  return {
    specVersion: DKG_SPEC_VERSION,
    ceremonyId,
    protocolElectionId,
    trusteeId,
    trusteeIndex,
    localSecretShare,
    operationalPublicKey: operationalPublicKey ?? null,
    createdAt: new Date().toISOString(),
  }
}

// ── Ceremony Transcript ──────────────────────────────────────────────────────

export function buildCeremonyTranscript({
  ceremonyId,
  protocolElectionId,
  config,
  rounds,
  result,
}) {
  if (!ceremonyId) throw new Error('ceremonyId is required')
  if (!protocolElectionId) throw new Error('protocolElectionId is required')

  const transcript = {
    specVersion: DKG_SPEC_VERSION,
    ceremonyId,
    protocolElectionId,
    config: config ?? null,
    rounds: rounds ?? [],
    result: result ?? null,
    completedAt: new Date().toISOString(),
  }

  const canonicalPayload = stableStringify(transcript)
  transcript.transcriptHash = sha256Hex(canonicalPayload)

  return transcript
}

// ── Hex encoding helpers ─────────────────────────────────────────────────────

export function bytesToHex(bytes) {
  return `0x${Buffer.from(bytes).toString('hex')}`
}

export function hexToBytes(hex) {
  const stripped = hex.startsWith('0x') ? hex.slice(2) : hex
  return Buffer.from(stripped, 'hex')
}

function parsePositiveInteger(value, label) {
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`${label} must be a positive integer`)
  }

  return value
}

function toUint8Array(value, label) {
  if (value instanceof Uint8Array) {
    return value
  }

  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
  }

  if (value instanceof ArrayBuffer) {
    return new Uint8Array(value)
  }

  throw new Error(`${label} must be a Uint8Array-compatible byte buffer`)
}

export function expectedGroth16PublicInputCount(candidateCount) {
  const normalizedCandidateCount = parsePositiveInteger(candidateCount, 'candidateCount')
  return 5 + 4 * normalizedCandidateCount
}

export function parseVoteKeysBundleCandidateCount(voteKeysBundle) {
  const bytes = toUint8Array(voteKeysBundle, 'voteKeysBundle')
  if (bytes.length < 1) {
    throw new Error('voteKeysBundle must contain at least the candidate-count byte')
  }

  return parsePositiveInteger(bytes[0], 'voteKeysBundle candidate count')
}

export function parseVerifierPublicInputCount(verifierSource) {
  if (typeof verifierSource !== 'string' || !verifierSource.trim()) {
    throw new Error('verifierSource must be a non-empty Solidity source string')
  }

  const match = verifierSource.match(
    /function\s+nPub\s*\(\)\s+external\s+(?:pure|view)\s+returns\s*\(\s*uint256\s*\)\s*\{\s*return\s+(\d+)\s*;\s*\}/m,
  )

  if (!match) {
    throw new Error('could not extract nPub() from Verifier.sol')
  }

  return parsePositiveInteger(Number.parseInt(match[1], 10), 'Verifier.sol nPub')
}

export function buildGroth16ArtifactIntegrity({
  candidateCount,
  voteKeysBundle,
  verifierSource,
}) {
  const expectedCandidateCount = parsePositiveInteger(candidateCount, 'candidateCount')
  const voteKeysCandidateCount = parseVoteKeysBundleCandidateCount(voteKeysBundle)
  const verifierPublicInputCount = parseVerifierPublicInputCount(verifierSource)
  const expectedVerifierPublicInputCount = expectedGroth16PublicInputCount(expectedCandidateCount)

  if (voteKeysCandidateCount !== expectedCandidateCount) {
    throw new Error(
      `vote-keys.bundle candidate count (${voteKeysCandidateCount}) does not match configured candidateCount (${expectedCandidateCount})`,
    )
  }

  if (verifierPublicInputCount !== expectedVerifierPublicInputCount) {
    throw new Error(
      `Verifier.sol nPub (${verifierPublicInputCount}) does not match expected ${expectedVerifierPublicInputCount} for candidateCount=${expectedCandidateCount}`,
    )
  }

  return {
    voteKeysCandidateCount,
    verifierPublicInputCount,
    expectedVerifierPublicInputCount,
  }
}

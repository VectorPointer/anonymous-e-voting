export const FIELD_BYTES = 32

function ensureString(value, label) {
  if (typeof value !== 'string') {
    throw new Error(`${label} must be a string`)
  }

  return value.trim()
}

export function normalizeHex(value, label = 'value') {
  const trimmed = ensureString(value, label)
  if (!/^0x[a-fA-F0-9]+$/.test(trimmed) || trimmed.length % 2 !== 0) {
    throw new Error(`${label} must be a 0x-prefixed hex string with an even number of digits`)
  }

  return `0x${trimmed.slice(2).toLowerCase()}`
}

export function normalizeFieldHex32(value, label = 'value') {
  const normalized = normalizeHex(value, label)
  if (normalized.length !== FIELD_BYTES * 2 + 2) {
    throw new Error(`${label} must be a 32-byte canonical hex value`)
  }

  return normalized
}

export function isFieldHex32(value) {
  try {
    normalizeFieldHex32(value)
    return true
  } catch {
    return false
  }
}

export function hexToBytes(value, label = 'value') {
  const normalized = normalizeHex(value, label).slice(2)
  const bytes = new Uint8Array(normalized.length / 2)

  for (let index = 0; index < normalized.length; index += 2) {
    bytes[index / 2] = Number.parseInt(normalized.slice(index, index + 2), 16)
  }

  return bytes
}

export function bytesToHex(bytes) {
  return `0x${Array.from(bytes)
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')}`
}

export function fieldHexToBytes(value, label = 'value') {
  return Uint8Array.from(hexToBytes(normalizeFieldHex32(value, label))).reverse()
}

export function bytesToFieldHex(bytes) {
  if (bytes.length !== FIELD_BYTES) {
    throw new Error(`field element bytes must be exactly ${FIELD_BYTES} bytes`)
  }

  return bytesToHex(Uint8Array.from(bytes).reverse())
}

export function normalizeFieldHexList(values, label = 'values') {
  if (!Array.isArray(values)) {
    throw new Error(`${label} must be an array`)
  }

  const normalized = values.map((value, index) => normalizeFieldHex32(value, `${label}[${index}]`))
  if (normalized.length === 0) {
    throw new Error(`${label} must contain at least one commitment`)
  }

  const unique = Array.from(new Set(normalized))
  if (unique.length !== normalized.length) {
    throw new Error(`${label} contains duplicate commitments`)
  }

  return unique.sort()
}

export function flattenFieldHexList(values, label = 'values') {
  if (!Array.isArray(values)) {
    throw new Error(`${label} must be an array`)
  }

  const normalized = values.map((value, index) => normalizeFieldHex32(value, `${label}[${index}]`))
  return Uint8Array.from(
    normalized.flatMap((value) => Array.from(fieldHexToBytes(value, label))),
  )
}

export function toArrayBuffer(bytes) {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
}

/**
 * Derive a 32-byte BN254 field-element hex string from a portal election UUID.
 * Uses the UUID bytes directly (128-bit value, always < Fr order).
 * Trivially invertible: last 32 hex chars → re-insert dashes → UUID.
 *
 * @param {string} portalElectionId - UUID, e.g. "550e8400-e29b-41d4-a716-446655440000"
 * @returns {string} 0x-prefixed 64-hex-char field element, e.g. "0x0000...550e8400..."
 */
export function deriveProtocolElectionId(portalElectionId) {
  const hex = portalElectionId.replace(/-/g, '') // 32 hex chars (128-bit UUID)
  return `0x${hex.padStart(64, '0')}`
}

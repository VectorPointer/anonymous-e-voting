import { createHash } from 'node:crypto'

export function stableStringify(value) {
  if (typeof value === 'bigint') {
    return JSON.stringify(value.toString())
  }

  if (Array.isArray(value)) {
    return `[${value.map((entry) => stableStringify(entry)).join(',')}]`
  }

  if (value && typeof value === 'object') {
    const entries = Object.entries(value).sort(([left], [right]) => left.localeCompare(right))
    return `{${entries.map(([key, entryValue]) => `${JSON.stringify(key)}:${stableStringify(entryValue)}`).join(',')}}`
  }

  return JSON.stringify(value)
}

export function sha256Hex(payload) {
  return `0x${createHash('sha256').update(payload).digest('hex')}`
}

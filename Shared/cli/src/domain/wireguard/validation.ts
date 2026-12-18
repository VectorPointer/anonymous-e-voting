// Pure validators. Throw ValidationError on bad input. No I/O.

import { ValidationError } from '../../core/errors.ts'

const IPV4_RE = /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/
const ENDPOINT_RE = /^[A-Za-z0-9.-]+:\d{1,5}$/
const WG_KEY_RE = /^[A-Za-z0-9+/]{43}=$/

export function validateIp(ip: string, label: string): void {
  if (!IPV4_RE.test(ip)) throw new ValidationError(`${label}: invalid IPv4 "${ip}"`)
}

export function validateEndpoint(endpoint: string, label: string): void {
  if (!ENDPOINT_RE.test(endpoint)) {
    throw new ValidationError(`${label}: invalid endpoint "${endpoint}" (expected host:port)`)
  }
  const portStr = endpoint.split(':').pop()!
  const port = Number(portStr)
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new ValidationError(`${label}: port out of range in "${endpoint}"`)
  }
}

export function validatePublicKey(key: string, label: string): void {
  if (!WG_KEY_RE.test(key)) {
    throw new ValidationError(`${label}: invalid WireGuard key (expected 44-char base64 ending with '=')`)
  }
}

export function validatePort(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 1 || value > 65535) {
    throw new ValidationError(`${label}: port out of range`)
  }
}

export function validateCidrPrefix(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 0 || value > 32) {
    throw new ValidationError(`${label}: CIDR prefix must be in [0,32]`)
  }
}

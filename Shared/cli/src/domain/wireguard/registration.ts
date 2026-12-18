// Reads and validates a node-registration.json file via the FileSystem port.

import type { FileSystem } from '../../ports/fs.ts'
import { ValidationError } from '../../core/errors.ts'
import type { NodeRegistration } from './types.ts'
import { validateEndpoint, validateIp, validatePublicKey } from './validation.ts'

const REQUIRED_FIELDS = ['wireguardPublicKey', 'wireguardEndpoint', 'wireguardVpnIp'] as const

export function readRegistration(fs: FileSystem, file: string, role: string): NodeRegistration {
  if (!fs.exists(file)) throw new ValidationError(`registration not found: ${file}`)
  let raw: unknown
  try { raw = JSON.parse(fs.readText(file)) }
  catch (e) { throw new ValidationError(`registration ${file}: invalid JSON (${(e as Error).message})`) }
  if (!raw || typeof raw !== 'object') throw new ValidationError(`registration ${file}: not an object`)
  const obj = raw as Record<string, unknown>
  for (const k of REQUIRED_FIELDS) {
    if (typeof obj[k] !== 'string' || !obj[k]) {
      throw new ValidationError(`registration ${file}: missing field ${k}`)
    }
  }
  const reg: NodeRegistration = {
    role,
    wireguardPublicKey: obj.wireguardPublicKey as string,
    wireguardEndpoint:  obj.wireguardEndpoint  as string,
    wireguardVpnIp:     obj.wireguardVpnIp     as string,
  }
  validatePublicKey(reg.wireguardPublicKey, `${role} wireguardPublicKey`)
  validateEndpoint(reg.wireguardEndpoint,    `${role} wireguardEndpoint`)
  validateIp(reg.wireguardVpnIp,             `${role} wireguardVpnIp`)
  return reg
}

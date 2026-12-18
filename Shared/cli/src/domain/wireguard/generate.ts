// Use case: generate full-mesh wg0.conf files for a consortium.
//
// Composes registration parsing → validation → per-host rendering → file
// emission via the FileSystem port. Produces a list of artifacts for the
// caller (op-runner) to surface in the audit summary.

import type { FileSystem } from '../../ports/fs.ts'
import type {
  GenerateInputs, GeneratedArtifact, HostConfig, NodeRegistration,
} from './types.ts'
import { buildPeersForHost, renderHostConfig } from './render.ts'
import { validateCidrPrefix, validatePort } from './validation.ts'

export function generateMeshConfigs(fs: FileSystem, input: GenerateInputs): GeneratedArtifact[] {
  validatePort(input.iface.listenPort, 'iface.listenPort')
  validateCidrPrefix(input.iface.cidrPrefix, 'iface.cidrPrefix')
  validatePort(input.iface.persistentKeepalive, 'iface.persistentKeepalive')
  if (input.registrations.length < 2) {
    throw new Error('mesh requires at least 2 registrations')
  }
  fs.ensureDir(input.outputDir)

  const artifacts: GeneratedArtifact[] = []

  for (const self of input.registrations) {
    const host = buildHost(self, input.registrations, input.privateKeyResolver)
    const rendered = renderHostConfig(host, input.iface)
    const filePath = fs.joinPath(input.outputDir, `${input.iface.name}-${self.role}.conf`)
    fs.writeText(filePath, rendered.content + '\n', 0o600)
    artifacts.push({
      path: filePath,
      hostName: self.role,
      hadPlaceholder: rendered.hadPlaceholder,
    })
  }

  return artifacts
}

function buildHost(
  self: NodeRegistration,
  all: readonly NodeRegistration[],
  privateKeyResolver: GenerateInputs['privateKeyResolver'],
): HostConfig {
  const { value, hint } = privateKeyResolver(self.role)
  return {
    hostName:       self.role,
    vpnIp:          self.wireguardVpnIp,
    privateKey:     value,
    privateKeyHint: hint,
    peers:          buildPeersForHost(self.role, all),
  }
}

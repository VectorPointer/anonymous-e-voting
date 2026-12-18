// Pure rendering of a wg0.conf for a single host. No I/O.
//
// Output is byte-stable for a given input — important for diff-based audits.

import type { HostConfig, InterfaceParams } from './types.ts'

export interface RenderResult {
  readonly content: string
  readonly hadPlaceholder: boolean
}

export function renderHostConfig(host: HostConfig, iface: InterfaceParams): RenderResult {
  const lines: string[] = ['[Interface]']
  let placeholder = false
  if (host.privateKey) {
    lines.push(`PrivateKey = ${host.privateKey}`)
  } else {
    lines.push(`# PrivateKey = <copy on ${host.hostName} from: ${host.privateKeyHint}>`)
    placeholder = true
  }
  lines.push(`Address = ${host.vpnIp}/${iface.cidrPrefix}`)
  lines.push(`ListenPort = ${iface.listenPort}`)
  lines.push('')

  for (const peer of host.peers) {
    lines.push('[Peer]')
    lines.push(`PublicKey = ${peer.publicKey}`)
    lines.push(`Endpoint = ${peer.endpoint}`)
    lines.push(`AllowedIPs = ${peer.vpnIp}/32`)
    lines.push(`PersistentKeepalive = ${iface.persistentKeepalive}`)
    lines.push('')
  }

  return { content: lines.join('\n'), hadPlaceholder: placeholder }
}

export function buildPeersForHost(
  selfRole: string,
  registrations: ReadonlyArray<{ role: string; wireguardPublicKey: string; wireguardEndpoint: string; wireguardVpnIp: string }>,
): { publicKey: string; endpoint: string; vpnIp: string }[] {
  return registrations
    .filter((r) => r.role !== selfRole)
    .map((r) => ({
      publicKey: r.wireguardPublicKey,
      endpoint:  r.wireguardEndpoint,
      vpnIp:     r.wireguardVpnIp,
    }))
}

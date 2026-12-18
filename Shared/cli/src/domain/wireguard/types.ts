// Pure data types for the WireGuard domain. No imports from runtime/ports.

export interface NodeRegistration {
  readonly role: string
  readonly wireguardPublicKey: string
  readonly wireguardEndpoint: string
  readonly wireguardVpnIp: string
}

export interface InterfaceParams {
  readonly name: string             // e.g. "wg0"
  readonly listenPort: number
  readonly cidrPrefix: number       // e.g. 24
  readonly persistentKeepalive: number
}

export interface PeerSpec {
  readonly publicKey: string
  readonly endpoint: string
  readonly vpnIp: string
}

export interface HostConfig {
  readonly hostName: string
  readonly vpnIp: string
  readonly privateKey: string | null   // null → emit placeholder line
  readonly privateKeyHint: string      // path or note shown in placeholder
  readonly peers: readonly PeerSpec[]
}

export interface GenerateInputs {
  readonly iface: InterfaceParams
  readonly registrations: readonly NodeRegistration[]
  readonly privateKeyResolver: (role: string) => { value: string | null; hint: string }
  readonly outputDir: string
}

export interface GeneratedArtifact {
  readonly path: string
  readonly hostName: string
  readonly hadPlaceholder: boolean
}

// WireGuard key generation. Curve25519 keypair, base64-encoded with the
// scalar clamping that wg-quick / wg genkey perform.
//
// Pure: takes a randomBytes function, returns key strings. No I/O.

export interface KeyPair {
  readonly privateKey: string  // 44-char base64
  readonly publicKey:  string  // 44-char base64
}

export type RandomBytes = (size: number) => Uint8Array

function clampPrivate(scalar: Uint8Array): Uint8Array {
  const out = new Uint8Array(scalar)
  out[0]  = (out[0]  ?? 0) & 248
  out[31] = (out[31] ?? 0) & 127
  out[31] = (out[31] ?? 0) | 64
  return out
}

export function generateKeyPair(rand: RandomBytes, scalarMultBase: (priv: Uint8Array) => Uint8Array): KeyPair {
  const priv = clampPrivate(rand(32))
  const pub  = scalarMultBase(priv)
  return {
    privateKey: Buffer.from(priv).toString('base64'),
    publicKey:  Buffer.from(pub).toString('base64'),
  }
}

// Default deps: node:crypto. Kept in a separate factory so tests can mock.
export async function defaultKeygenDeps(): Promise<{ rand: RandomBytes; scalarMultBase: (p: Uint8Array) => Uint8Array }> {
  const { randomBytes, createPrivateKey, createPublicKey } = await import('node:crypto')
  return {
    rand: (n) => new Uint8Array(randomBytes(n)),
    scalarMultBase: (priv) => {
      // Build an X25519 PKCS#8 from the raw scalar to derive the public key
      // through the standard crypto pipeline rather than rolling our own.
      const pkcs8Header = Buffer.from('302e020100300506032b656e04220420', 'hex')
      const der = Buffer.concat([pkcs8Header, Buffer.from(priv)])
      const keyObject = createPrivateKey({ key: der, format: 'der', type: 'pkcs8' })
      const pubObject = createPublicKey(keyObject)
      const spki = pubObject.export({ format: 'der', type: 'spki' }) as Buffer
      // X25519 SPKI ends with the 32-byte raw public key.
      return new Uint8Array(spki.subarray(spki.length - 32))
    },
  }
}

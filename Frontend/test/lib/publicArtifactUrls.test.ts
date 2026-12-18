import { afterEach, describe, expect, it, vi } from 'vitest'
import { resolveCryptoCoreArtifacts, resolvePublicArtifactUrl } from '../../src/lib/publicArtifactUrls'

function setLocation(href: string): void {
  vi.stubGlobal('window', {
    location: new URL(href),
  })
}

const ip = import.meta.env.LAN_IP || '192.168.1.105';

describe('public artifact URL resolution', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('rewrites loopback artifact URLs to the current LAN origin', () => {
    setLocation(`https://${ip}:5173/e/election/register`)

    expect(resolvePublicArtifactUrl('https://localhost:5173/artifacts/elections/1/crypto-core/crypto_core.js')).toBe(
      `https://${ip}:5173/artifacts/elections/1/crypto-core/crypto_core.js`,
    )
    expect(resolvePublicArtifactUrl('http://127.0.0.1:3000/artifacts/elections/1/census/snapshot.json?x=1')).toBe(
      `https://${ip}:5173/artifacts/elections/1/census/snapshot.json?x=1`,
    )
  })

  it('keeps loopback artifact URLs unchanged when browsing on localhost', () => {
    setLocation('https://localhost:5173/e/election/register')

    expect(resolvePublicArtifactUrl('https://localhost:5173/artifacts/elections/1/crypto-core/crypto_core.js')).toBe(
      'https://localhost:5173/artifacts/elections/1/crypto-core/crypto_core.js',
    )
  })

  it('normalizes crypto-core js and wasm URLs together', () => {
    setLocation(`https://${ip}:5173/e/election/register`)

    expect(resolveCryptoCoreArtifacts({
      jsUrl: 'https://localhost:5173/artifacts/crypto-core.js',
      jsHash: `0x${'22'.repeat(32)}`,
      wasmUrl: 'https://localhost:5173/artifacts/crypto-core.wasm',
      wasmHash: `0x${'33'.repeat(32)}`,
    })).toEqual({
      jsUrl: `https://${ip}:5173/artifacts/crypto-core.js`,
      jsHash: `0x${'22'.repeat(32)}`,
      wasmUrl: `https://${ip}:5173/artifacts/crypto-core.wasm`,
      wasmHash: `0x${'33'.repeat(32)}`,
    })
  })
})

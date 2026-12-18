import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  requestRegistrationAccess: vi.fn(),
  registerCommitment: vi.fn(),
  getElectionPublicBundle: vi.fn(),
  loadCryptoCoreRuntime: vi.fn(),
  createRegistration: vi.fn(),
  saveIdentity: vi.fn(),
  saveCommitment: vi.fn(),
}))

vi.mock('../../src/clients/caClient', () => ({
  requestRegistrationAccess: mocks.requestRegistrationAccess,
  registerCommitment: mocks.registerCommitment,
}))

vi.mock('../../src/clients/electionsClient', () => ({
  getElectionPublicBundle: mocks.getElectionPublicBundle,
}))

vi.mock('crypto-core/web', () => ({
  loadCryptoCoreRuntime: mocks.loadCryptoCoreRuntime,
  createRegistration: mocks.createRegistration,
}))

vi.mock('../../src/lib/storage', () => ({
  saveIdentity: mocks.saveIdentity,
  saveCommitment: mocks.saveCommitment,
}))

import { registerVoter } from '../../src/use-cases/voter-register'

describe('registerVoter', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('derives the commitment using the protocolElectionId from the bundle and persists local secret material only after CA acceptance', async () => {
    const sealedIdentity = new Uint8Array(48).fill(9)

    mocks.requestRegistrationAccess.mockResolvedValue({
      ok: true,
      value: {
        registrationToken: 'registration-token',
        registrationTokenExpiresAt: '2026-03-28T12:10:00.000Z',
      },
    })
    mocks.getElectionPublicBundle.mockResolvedValue({
      ok: true,
      value: {
        portalElectionId: '11111111-1111-1111-1111-111111111111',
        artifactsConfig: {
          cryptoCore: {
            jsUrl: '/artifacts/crypto-core.js',
            jsHash: `0x${'22'.repeat(32)}`,
            wasmUrl: '/artifacts/crypto-core.wasm',
            wasmHash: `0x${'33'.repeat(32)}`,
          },
        },
      },
    })
    mocks.loadCryptoCoreRuntime.mockResolvedValue({
      Identity: {},
    })
    mocks.createRegistration.mockReturnValue({
      sealedIdentity,
      commitment: `0x${'55'.repeat(32)}`,
      publicKey: new Uint8Array(64).fill(4),
    })
    mocks.registerCommitment.mockResolvedValue({
      ok: true,
      value: {
        commitment: `0x${'55'.repeat(32)}`,
        acceptedAt: '2026-03-28T12:00:00.000Z',
        signature: null,
      },
    })
    mocks.saveIdentity.mockResolvedValue({ ok: true, value: undefined })
    mocks.saveCommitment.mockResolvedValue({ ok: true, value: undefined })

    const result = await registerVoter({
      portalElectionId: 'portal-election-1',
      user: ' alice@example.com ',
      code: 'ABC123',
      pin: '123456',
    })

    expect(result).toEqual({
      ok: true,
      value: {
        commitment: `0x${'55'.repeat(32)}`,
      },
    })
    expect(mocks.requestRegistrationAccess).toHaveBeenCalledWith('portal-election-1', 'alice@example.com', 'ABC123')
    expect(mocks.createRegistration).toHaveBeenCalledWith(
      { Identity: {} },
      {
        protocolElectionId: '0x0000000000000000000000000000000011111111111111111111111111111111',
        pin: '123456',
      },
    )
    expect(mocks.registerCommitment).toHaveBeenCalledWith({
      portalElectionId: 'portal-election-1',
      commitment: `0x${'55'.repeat(32)}`,
      registrationToken: 'registration-token',
    })
    expect(mocks.saveIdentity).toHaveBeenCalledWith(
      'portal-election-1',
      sealedIdentity,
    )
    expect(mocks.saveCommitment).toHaveBeenCalledWith('portal-election-1', `0x${'55'.repeat(32)}`)
  })

  it('does not persist local secrets when the CA rejects commitment registration', async () => {
    mocks.requestRegistrationAccess.mockResolvedValue({
      ok: true,
      value: {
        registrationToken: 'registration-token',
        registrationTokenExpiresAt: '2026-03-28T12:10:00.000Z',
      },
    })
    mocks.getElectionPublicBundle.mockResolvedValue({
      ok: true,
      value: {
        portalElectionId: '11111111-1111-1111-1111-111111111111',
        artifactsConfig: {
          cryptoCore: {
            jsUrl: '/artifacts/crypto-core.js',
            jsHash: `0x${'22'.repeat(32)}`,
            wasmUrl: '/artifacts/crypto-core.wasm',
            wasmHash: `0x${'33'.repeat(32)}`,
          },
        },
      },
    })
    mocks.loadCryptoCoreRuntime.mockResolvedValue({
      Identity: {},
    })
    mocks.createRegistration.mockReturnValue({
      sealedIdentity: new Uint8Array(48).fill(9),
      commitment: `0x${'55'.repeat(32)}`,
      publicKey: new Uint8Array(64).fill(4),
    })
    mocks.registerCommitment.mockResolvedValue({
      ok: false,
      error: {
        message: 'Duplicate commitment',
      },
    })

    const result = await registerVoter({
      portalElectionId: 'portal-election-1',
      user: 'alice@example.com',
      code: 'ABC123',
      pin: '123456',
    })

    expect(result.ok).toBe(false)
    expect(mocks.saveIdentity).not.toHaveBeenCalled()
    expect(mocks.saveCommitment).not.toHaveBeenCalled()
  })

  it.todo('persists the signed CA registration receipt so voters can later prove censorship after freeze')
})

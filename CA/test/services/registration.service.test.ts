import jwt from 'jsonwebtoken'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  verifyForElection: vi.fn(),
  markUsedForElectionUser: vi.fn(),
  ensureRegistrationOpen: vi.fn(),
}))

vi.mock('../../src/database.js', () => ({
  ElectionVoterCredentialRepository: {
    verifyForElection: mocks.verifyForElection,
    markUsedForElectionUser: mocks.markUsedForElectionUser,
  },
}))

vi.mock('../../src/services/platform-election.service.js', () => ({
  platformElectionService: {
    ensureRegistrationOpen: mocks.ensureRegistrationOpen,
  },
}))

vi.mock('../../src/config.js', () => ({
  CA_SIGNING_PRIVATE_KEY: '-----BEGIN PRIVATE KEY-----\nMC4CAQAwBQYDK2VwBCIEIIwMeHo7yMP27NUeVh149Gg+at2Pgdkms3Rxi0VDJQkI\n-----END PRIVATE KEY-----',
  JWT_SECRET: 'super-secret-registration-key',
  REGISTRATION_TOKEN_EXPIRES_IN: '10m',
}))

import { RegistrationService } from '../../src/services/registration.service.js'

describe('RegistrationService', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('issues a short-lived registration token only during REGISTRATION', async () => {
    mocks.ensureRegistrationOpen.mockResolvedValue({ ok: true, value: true })
    mocks.verifyForElection.mockResolvedValue({
      ok: true,
      value: {
        userId: 'alice@example.com',
        used: false,
      },
    })

    const service = new RegistrationService()
    const result = await service.requestAccess({
      portalElectionId: 'portal-election-1',
      user: 'alice@example.com',
      code: 'ABC123',
    })

    expect(result.ok).toBe(true)
    if (!result.ok) {
      throw new Error('Expected requestAccess to succeed')
    }

    const decoded = jwt.verify(result.value.registrationToken, 'super-secret-registration-key') as jwt.JwtPayload
    expect(decoded).toMatchObject({
      purpose: 'election-registration',
      portalElectionId: 'portal-election-1',
      userId: 'alice@example.com',
    })
    expect(Date.parse(result.value.registrationTokenExpiresAt)).not.toBeNaN()
  })

  it('registers a normalized commitment and returns a signed receipt', async () => {
    mocks.ensureRegistrationOpen.mockResolvedValue({ ok: true, value: true })
    mocks.verifyForElection.mockResolvedValue({
      ok: true,
      value: {
        userId: 'alice@example.com',
        used: false,
      },
    })
    mocks.markUsedForElectionUser.mockResolvedValue({
      ok: true,
      value: '2026-03-28T12:00:00.000Z',
    })

    const service = new RegistrationService()
    const accessResult = await service.requestAccess({
      portalElectionId: 'portal-election-1',
      user: 'alice@example.com',
      code: 'ABC123',
    })

    if (!accessResult.ok) {
      throw new Error('Expected requestAccess to succeed')
    }

    const result = await service.registerCommitment({
      portalElectionId: 'portal-election-1',
      commitment: ` 0x${'AB'.repeat(32)} `,
      registrationToken: accessResult.value.registrationToken,
    })

    expect(mocks.markUsedForElectionUser).toHaveBeenCalledWith({
      portalElectionId: 'portal-election-1',
      userId: 'alice@example.com',
      commitment: `0x${'ab'.repeat(32)}`,
    })
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error('Expected registerCommitment to succeed')
    expect(result.value.commitment).toBe(`0x${'ab'.repeat(32)}`)
    expect(result.value.acceptedAt).toBe('2026-03-28T12:00:00.000Z')
    expect(result.value.signature).toMatch(/^0x[a-f0-9]+$/)
  })

  it('rejects registration tokens minted for a different election', async () => {
    mocks.ensureRegistrationOpen.mockResolvedValue({ ok: true, value: true })
    mocks.verifyForElection.mockResolvedValue({
      ok: true,
      value: {
        userId: 'alice@example.com',
        used: false,
      },
    })

    const service = new RegistrationService()
    const accessResult = await service.requestAccess({
      portalElectionId: 'portal-election-1',
      user: 'alice@example.com',
      code: 'ABC123',
    })

    if (!accessResult.ok) {
      throw new Error('Expected requestAccess to succeed')
    }

    const result = await service.registerCommitment({
      portalElectionId: 'portal-election-2',
      commitment: `0x${'ab'.repeat(32)}`,
      registrationToken: accessResult.value.registrationToken,
    })

    expect(result).toEqual({
      ok: false,
      error: 'Registration token does not belong to this election',
    })
    expect(mocks.markUsedForElectionUser).not.toHaveBeenCalled()
  })

  it('always returns a non-null signed registration receipt', async () => {
    mocks.ensureRegistrationOpen.mockResolvedValue({ ok: true, value: true })
    mocks.verifyForElection.mockResolvedValue({
      ok: true,
      value: { userId: 'bob@example.com', used: false },
    })
    mocks.markUsedForElectionUser.mockResolvedValue({
      ok: true,
      value: '2026-04-01T10:00:00.000Z',
    })
    mocks.getProtocolElectionId.mockResolvedValue({
      ok: true,
      value: `0x${'33'.repeat(32)}`,
    })

    const service = new RegistrationService()
    const accessResult = await service.requestAccess({
      portalElectionId: 'portal-election-1',
      user: 'bob@example.com',
      code: 'XYZ789',
    })
    if (!accessResult.ok) throw new Error('Expected requestAccess to succeed')

    const result = await service.registerCommitment({
      portalElectionId: 'portal-election-1',
      commitment: `0x${'cc'.repeat(32)}`,
      registrationToken: accessResult.value.registrationToken,
    })

    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error('Expected registerCommitment to succeed')
    expect(typeof result.value.signature).toBe('string')
    expect(result.value.signature).toMatch(/^0x[a-f0-9]{128}$/)
  })
})

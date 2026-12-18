import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const fetchMock = vi.fn()

vi.mock('../../src/config.js', () => ({
  ISEGO_BACKEND_URL: 'https://portal.example',
  INTERNAL_API_KEY: 'test-internal-api-key-1234567890abcd',
}))

import { PlatformElectionService } from '../../src/services/platform-election.service.js'

describe('PlatformElectionService', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('accepts registration only while the backend still reports REGISTRATION without a frozen snapshot', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      headers: { get: () => null },
      json: async () => ({
        state: 'REGISTRATION',
        merkleRoot: null,
        snapshotHash: null,
      }),
    })

    const service = new PlatformElectionService()
    const result = await service.ensureRegistrationOpen('portal-election-1')

    expect(fetchMock).toHaveBeenCalledWith(
      'https://portal.example/internal/v1/elections/portal-election-1/state',
      expect.objectContaining({
        method: 'GET',
        headers: expect.objectContaining({
          Authorization: 'Bearer test-internal-api-key-1234567890abcd',
          'X-Caller-Service': 'ca',
        }),
      }),
    )
    expect(result).toEqual({ ok: true, value: true })
  })

  it('rejects new commitments once the frozen snapshot is already published', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      headers: { get: () => null },
      json: async () => ({
        state: 'REGISTRATION',
        merkleRoot: `0x${'11'.repeat(32)}`,
        snapshotHash: `0x${'22'.repeat(32)}`,
      }),
    })

    const service = new PlatformElectionService()
    const result = await service.ensureRegistrationOpen('portal-election-1')

    expect(result).toEqual({
      ok: false,
      error: 'Election registration is already frozen and no longer accepts new commitments',
    })
  })
})

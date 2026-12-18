import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../src/config/env.js', () => ({
  env: {
    CA_BASE_URL: 'https://ca.example',
  },
}))

import { CaAdminClientService } from '../../src/services/ca/ca-admin-client.service.js'

describe('CaAdminClientService', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('parses successful census uploads from the CA contract', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      inserted: 2,
      rows: 2,
      format: 'user;code',
    }), {
      status: 201,
      headers: { 'Content-Type': 'application/json' },
    })))

    const service = new CaAdminClientService()
    await expect(service.uploadElectionCensus(
      'portal-election-1',
      `0x${'11'.repeat(32)}`,
      16,
      'alice@example.com;ABC123',
      'ca-token',
    )).resolves.toEqual({
      inserted: 2,
      rows: 2,
      format: 'user;code',
    })
  })

  it('rejects malformed freeze responses from the CA', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      snapshotHash: `0x${'22'.repeat(32)}`,
      commitmentCount: 1,
      commitments: 'not-an-array',
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })))

    const service = new CaAdminClientService()
    await expect(service.freezeElectionCensus(
      'portal-election-1',
      `0x${'11'.repeat(32)}`,
      16,
      'portal-election-1',
      'ca-token',
    )).rejects.toThrowError('CA census freeze returned an invalid response')
  })

  it('surfaces a clear error when the CA is unreachable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')))

    const service = new CaAdminClientService()
    await expect(service.uploadElectionCensus(
      'portal-election-1',
      `0x${'11'.repeat(32)}`,
      16,
      'alice@example.com;ABC123',
      'ca-token',
    )).rejects.toThrowError('CA census upload is unavailable at https://ca.example: fetch failed')
  })
})

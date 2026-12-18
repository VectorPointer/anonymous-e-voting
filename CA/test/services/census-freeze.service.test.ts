import { describe, expect, it, beforeEach, vi } from 'vitest'
import { sha256Hex, stableStringify } from '../../../Shared/crypto/canonical-json.js'
import { buildFrozenCensusSnapshot } from '../../../Shared/crypto/protocol.js'

const mocks = vi.hoisted(() => ({
  listCommitmentsForElection: vi.fn(),
  mkdir: vi.fn(),
  writeFile: vi.fn(),
}))

vi.mock('../../src/database.js', () => ({
  ElectionVoterCredentialRepository: {
    listCommitmentsForElection: mocks.listCommitmentsForElection,
  },
}))

vi.mock('../../src/config.js', () => ({
  ARTIFACTS_DIR: '/tmp/pti-ca-artifacts',
  CA_SIGNING_PRIVATE_KEY: '-----BEGIN PRIVATE KEY-----\nMC4CAQAwBQYDK2VwBCIEIIwMeHo7yMP27NUeVh149Gg+at2Pgdkms3Rxi0VDJQkI\n-----END PRIVATE KEY-----',
}))

vi.mock('node:fs/promises', () => ({
  mkdir: mocks.mkdir,
  writeFile: mocks.writeFile,
}))

import { CensusFreezeService } from '../../src/services/census-freeze.service.js'

describe('CensusFreezeService', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('persists a canonical frozen census snapshot', async () => {
    const commitments = [
      `0x${'bb'.repeat(32)}`,
      `0x${'aa'.repeat(32)}`,
    ]
    mocks.listCommitmentsForElection.mockResolvedValue({ ok: true, value: commitments })

    const service = new CensusFreezeService()
    const result = await service.freeze({
      portalElectionId: 'portal-election-1',
      merkleTreeDepth: 8,
    })

    const expectedSnapshot = buildFrozenCensusSnapshot({
      portalElectionId: 'portal-election-1',
      merkleTreeDepth: 8,
      commitments,
    })
    const expectedJson = stableStringify(expectedSnapshot)

    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error('Expected freeze to succeed')
    expect(result.value.snapshotHash).toBe(sha256Hex(expectedJson))
    expect(result.value.commitmentCount).toBe(2)
    expect(result.value.commitments).toEqual([
      `0x${'aa'.repeat(32)}`,
      `0x${'bb'.repeat(32)}`,
    ])
    expect(result.value.snapshotSignature).toMatch(/^0x[a-f0-9]+$/)
    expect(mocks.mkdir).toHaveBeenCalledWith('/tmp/pti-ca-artifacts/elections/portal-election-1/census', {
      recursive: true,
    })
    expect(mocks.writeFile).toHaveBeenCalledWith(
      '/tmp/pti-ca-artifacts/elections/portal-election-1/census/frozen-census.snapshot.json',
      expectedJson,
      'utf8',
    )
  })

  it('rejects freeze requests when no commitments were registered', async () => {
    mocks.listCommitmentsForElection.mockResolvedValue({ ok: true, value: [] })

    const service = new CensusFreezeService()
    const result = await service.freeze({
      portalElectionId: 'portal-election-1',
      merkleTreeDepth: 8,
    })

    expect(result).toEqual({
      ok: false,
      error: 'No commitments registered for this election',
    })
    expect(mocks.writeFile).not.toHaveBeenCalled()
  })

  it('emits an authenticated snapshot signature alongside the frozen census artifact', async () => {
    const commitments = [`0x${'dd'.repeat(32)}`]
    mocks.listCommitmentsForElection.mockResolvedValue({ ok: true, value: commitments })

    const service = new CensusFreezeService()
    const result = await service.freeze({
      portalElectionId: 'portal-election-2',
      merkleTreeDepth: 10,
    })

    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error('Expected freeze to succeed')
    expect(typeof result.value.snapshotSignature).toBe('string')
    expect(result.value.snapshotSignature).toMatch(/^0x[a-f0-9]{128}$/)
  })
})

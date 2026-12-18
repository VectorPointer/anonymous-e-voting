import { describe, expect, it } from 'vitest'
import { MAX_CANDIDATES } from '../../../../Shared/crypto/protocol.js'
import { hasFrozenCensusSnapshot } from '../../../../Shared/crypto/election-lifecycle.js'
import {
  assertReadyForRegistration,
  assertReadyForVoting,
} from '../../../src/services/elections/election-state-guards.js'

const READY_ARTIFACTS = {
  status: 'ready',
  candidateCount: MAX_CANDIDATES,
  tallyPublicKey: `0x${'aa'.repeat(32)}`,
} as const

const ANCHORED_SNAPSHOT = {
  state: 'ANCHORED',
  frozen: true,
  anchored: true,
  reason: null,
  anchor: null,
} as const

const ON_CHAIN_STATE = {
  electionContract: `0x${'11'.repeat(20)}`,
  verifierContract: `0x${'22'.repeat(20)}`,
  snapshotAnchor: {},
} as const

describe('hasFrozenCensusSnapshot', () => {
  it('returns true only when both merkleRoot and snapshotHash are present', () => {
    expect(hasFrozenCensusSnapshot({ merkleRoot: '0xabc', snapshotHash: '0xdef' })).toBe(true)
  })

  it('returns false when only merkleRoot is set', () => {
    expect(hasFrozenCensusSnapshot({ merkleRoot: '0xabc', snapshotHash: null })).toBe(false)
  })

  it('returns false when only snapshotHash is set', () => {
    expect(hasFrozenCensusSnapshot({ merkleRoot: null, snapshotHash: '0xdef' })).toBe(false)
  })

  it('returns false when both are missing', () => {
    expect(hasFrozenCensusSnapshot({ merkleRoot: null, snapshotHash: null })).toBe(false)
  })
})

describe('election-state-guards', () => {
  it('rejects REGISTRATION when roster count or artifacts are missing', () => {
    expect(() => assertReadyForRegistration({
      options: ['Alice', 'Bob'],
      rosterCount: 0,
      registeredVotersCount: 0,
      artifactsConfig: null,
      dkgImported: false,
    })).toThrowError('Missing prerequisites: rosterCount (upload a CSV census first), artifactsConfig')
  })

  it('rejects VOTING when the frozen census root or hash is missing', () => {
    expect(() => assertReadyForVoting({
      options: ['Alice', 'Bob'],
      rosterCount: 10,
      registeredVotersCount: 10,
      artifactsConfig: READY_ARTIFACTS as never,
      onChainState: ON_CHAIN_STATE as never,
      dkgImported: true,
      merkleRoot: null,
      snapshotHash: null,
    })).toThrowError('Missing prerequisites: merkleRoot, snapshotHash')
  })

  it('rejects VOTING when the artifact candidate count diverges from the election ballot', () => {
    expect(() => assertReadyForVoting({
      options: ['Alice', 'Bob'],
      rosterCount: 10,
      registeredVotersCount: 10,
      artifactsConfig: {
        status: 'ready',
        candidateCount: 1,
        tallyPublicKey: `0x${'aa'.repeat(32)}`,
      } as never,
      dkgImported: true,
      merkleRoot: `0x${'11'.repeat(32)}`,
      snapshotHash: `0x${'22'.repeat(32)}`,
      censusSnapshotStatus: ANCHORED_SNAPSHOT,
    })).toThrowError(`artifactsConfig.candidateCount must equal fixed MAX_CANDIDATES (${MAX_CANDIDATES})`)
  })

  it('rejects VOTING when the tally key comes from a local fallback instead of an imported DKG artifact', () => {
    expect(() => assertReadyForVoting({
      options: ['Alice', 'Bob'],
      rosterCount: 10,
      registeredVotersCount: 10,
      artifactsConfig: READY_ARTIFACTS as never,
      dkgImported: false,
      merkleRoot: `0x${'11'.repeat(32)}`,
      snapshotHash: `0x${'22'.repeat(32)}`,
      censusSnapshotStatus: ANCHORED_SNAPSHOT,
    })).toThrowError('dkgArtifact (the trustee DKG ceremony must be imported before voting can open)')
  })

})

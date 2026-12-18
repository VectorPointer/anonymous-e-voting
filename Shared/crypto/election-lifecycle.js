import { normalizeHex } from './hex.js'

function readNormalizedHex(value) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    return { present: false, value: null }
  }

  try {
    return { present: true, value: normalizeHex(value) }
  } catch {
    return { present: true, value: null }
  }
}

function getSnapshotAnchor(onChainState) {
  if (!onChainState || typeof onChainState !== 'object') {
    return null
  }

  const anchor = onChainState.snapshotAnchor
  return anchor && typeof anchor === 'object' ? anchor : null
}

export function hasFrozenCensusSnapshot(election) {
  return Boolean(election?.merkleRoot && election?.snapshotHash)
}

export function buildCensusSnapshotStatus(election) {
  const merkleRoot = readNormalizedHex(election?.merkleRoot)
  const snapshotHash = readNormalizedHex(election?.snapshotHash)

  if (!merkleRoot.present && !snapshotHash.present) {
    return {
      state: 'UNFROZEN',
      frozen: false,
      anchored: false,
      reason: 'Census snapshot has not been frozen yet.',
      anchor: null,
    }
  }

  if (!merkleRoot.value || !snapshotHash.value) {
    return {
      state: 'INVALID',
      frozen: false,
      anchored: false,
      reason: 'Frozen census is incomplete: merkleRoot and snapshotHash must exist together.',
      anchor: null,
    }
  }

  const anchor = getSnapshotAnchor(election?.onChainState)
  if (!anchor) {
    return {
      state: 'FROZEN_UNANCHORED',
      frozen: true,
      anchored: false,
      reason: 'Census snapshot is frozen but no verified on-chain anchor has been imported.',
      anchor: null,
    }
  }

  const anchorMerkleRoot = readNormalizedHex(anchor.merkleRoot)
  const anchorSnapshotHash = readNormalizedHex(anchor.snapshotHash)
  if (anchorMerkleRoot.value !== merkleRoot.value || anchorSnapshotHash.value !== snapshotHash.value) {
    return {
      state: 'INVALID',
      frozen: true,
      anchored: false,
      reason: 'Imported on-chain anchor does not match the current frozen census snapshot.',
      anchor,
    }
  }

  return {
    state: 'ANCHORED',
    frozen: true,
    anchored: true,
    reason: null,
    anchor,
  }
}

export function hasAnchoredCensusSnapshot(election) {
  return buildCensusSnapshotStatus(election).anchored
}

export function isVoterRegistrationOpen(election) {
  return election?.state === 'REGISTRATION' && buildCensusSnapshotStatus(election).state === 'UNFROZEN'
}

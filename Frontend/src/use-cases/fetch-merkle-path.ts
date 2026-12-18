import { parseFrozenCensusSnapshot } from '../clients/parsers'
import * as electionsClient from '../clients/electionsClient'
import { fetchVerifiedJson, loadCryptoCoreRuntime } from 'crypto-core/web'
import { loadCommitment, saveMerklePath } from '../lib/storage'
import { resolveCryptoCoreArtifacts, resolvePublicArtifactUrl } from '../lib/publicArtifactUrls'
import { deriveProtocolElectionId } from '../../../Shared/crypto/hex.js'
import type { Result } from '../lib/result'
import type { ElectionPublicBundle, FrozenCensusSnapshot, MerklePathBundle } from '../types'


function validateSnapshotAgainstBundle(snapshot: FrozenCensusSnapshot, bundle: ElectionPublicBundle): void {
  if (snapshot.portalElectionId !== bundle.portalElectionId) {
    throw new Error('Frozen census snapshot does not belong to this portal election')
  }
  if (snapshot.protocolElectionId !== deriveProtocolElectionId(bundle.portalElectionId)) {
    throw new Error('Frozen census snapshot does not belong to this election identifier')
  }
  if (snapshot.specVersion !== bundle.specVersion) {
    throw new Error('Frozen census snapshot was published for a different protocol version')
  }
  if (snapshot.merkleTreeDepth !== bundle.merkleTreeDepth) {
    throw new Error('Frozen census snapshot Merkle depth does not match the published election bundle')
  }
  if (snapshot.commitmentCount !== snapshot.commitments.length) {
    throw new Error('Frozen census snapshot commitmentCount does not match commitments.length')
  }
}

/**
 * Returns the position of `commitment` in the sorted `commitments` array,
 * or -1 if not found. Uses binary search (O(log N)).
 */
function binarySearchCommitment(commitments: string[], commitment: string): number {
  let lo = 0
  let hi = commitments.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1
    if (commitments[mid] === commitment) return mid
    if (commitments[mid] < commitment) lo = mid + 1
    else hi = mid - 1
  }
  return -1
}

function shuffled<T>(arr: T[]): T[] {
  const out = [...arr]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

/**
 * Picks `count` distinct random indices from [0, total), excluding `exclude`.
 */
function randomDecoyIndices(total: number, exclude: number, count: number): number[] {
  const decoys = new Set<number>()
  while (decoys.size < Math.min(count, total - 1)) {
    const idx = Math.floor(Math.random() * total)
    if (idx !== exclude) decoys.add(idx)
  }
  return Array.from(decoys)
}

export async function fetchMerklePath(
  portalElectionId: string,
): Promise<Result<MerklePathBundle>> {
  try {
    const bundleResult = await electionsClient.getElectionPublicBundle(portalElectionId)
    if (!bundleResult.ok) {
      return { ok: false, error: new Error(bundleResult.error.message) }
    }

    if (!bundleResult.value.merkleRoot || !bundleResult.value.snapshotHash || !bundleResult.value.snapshotUrl) {
      return {
        ok: false,
        error: new Error('Frozen census snapshot is not published yet for this election.'),
      }
    }

    const commitmentResult = await loadCommitment(portalElectionId)
    if (!commitmentResult.ok) {
      return {
        ok: false,
        error: new Error(
          'Commitment not found in local storage. Please return to the registration step on this browser.',
        ),
      }
    }

    // Download and verify the snapshot — needed to find our index via binary search.
    // The snapshot is small (~32 KB for 1024 voters) and already public.
    const snapshot = await fetchVerifiedJson(
      resolvePublicArtifactUrl(bundleResult.value.snapshotUrl),
      bundleResult.value.snapshotHash,
      'frozen census snapshot',
      parseFrozenCensusSnapshot,
    )
    validateSnapshotAgainstBundle(snapshot, bundleResult.value)

    // Binary-search the sorted commitment list to find our leaf index.
    // This avoids building the full Merkle tree locally (O(log N) vs O(N·log N)).
    const ownCommitment = commitmentResult.value
    const leafIndex = binarySearchCommitment(snapshot.commitments, ownCommitment)
    if (leafIndex === -1) {
      return {
        ok: false,
        error: new Error('This browser commitment is not present in the published frozen census snapshot.'),
      }
    }

    // Adaptive k = max(MIN_K, sqrt(N)): at the sqrt(N) midpoint each doubling
    // of k halves the guessing probability but costs equal extra bandwidth,
    // so beyond sqrt(N) the returns diminish sharply.
    const n = snapshot.commitments.length
    const k = Math.max(1, Math.round(Math.sqrt(n)))
    const decoys = randomDecoyIndices(n, leafIndex, k - 1)
    // Make the order of requests random 
    const indices = shuffled([leafIndex, ...decoys])
    const batchResult = await electionsClient.fetchBatchMerklePaths(
      portalElectionId,
      indices,
    )
    if (!batchResult.ok) {
      return { ok: false, error: new Error(batchResult.error.message) }
    }

    // Find our path from the shuffled response.
    const ownEntry = batchResult.value.paths.find(p => p.commitment === ownCommitment)
    if (!ownEntry) {
      return { ok: false, error: new Error('Server did not return a path for our commitment.') }
    }

    // Verify the path locally using crypto-core (O(depth) hashes — milliseconds).
    const runtime = await loadCryptoCoreRuntime(
      resolveCryptoCoreArtifacts(bundleResult.value.artifactsConfig.cryptoCore),
    )
    const merklePathBundle: MerklePathBundle = {
      portalElectionId,
      commitment: ownEntry.commitment,
      merkleRoot: ownEntry.merkleRoot,
      siblings: ownEntry.siblings,
      depth: ownEntry.depth,
    }

    // MerklePath.fromRecord validates that the path reconstructs the correct root.
    runtime.MerklePath.fromRecord(merklePathBundle)

    // Cross-check the root from the path with the on-chain root in the bundle.
    if (ownEntry.merkleRoot !== bundleResult.value.merkleRoot) {
      return { ok: false, error: new Error('Merkle path root does not match the published election root.') }
    }

    const saveResult = await saveMerklePath(merklePathBundle)
    if (!saveResult.ok) {
      return { ok: false, error: new Error('Failed to cache the Merkle path locally.') }
    }

    return { ok: true, value: merklePathBundle }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error : new Error('Failed to prepare the local Merkle path.'),
    }
  }
}

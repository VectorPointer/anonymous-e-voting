import { env } from '../../config/env.js'
import { bytesToFieldHex, fieldHexToBytes } from '../../../../Shared/crypto/hex.js'
import { buildFrozenCensusArtifactPath } from '../../../../Shared/crypto/protocol.js'
import { loadPrebuiltCryptoCoreNodeModule, type CensusHandle } from '../crypto/crypto-build.service.js'

const FR_BYTES = 32

export interface MerklePathEntry {
  commitment: string
  merkleRoot: string
  siblings: Array<{ hash: string; position: 'left' | 'right' }>
  depth: number
}

export interface BatchMerklePathsResponse {
  paths: MerklePathEntry[]
  merkleRoot: string
}

// In-memory cache: electionId → census object (immutable after census freeze).
const censusCache = new Map<string, { census: CensusHandle; commitments: string[] }>()

function getCaBaseUrl(): string {
  return env.CA_BASE_URL
}

async function fetchSnapshot(portalElectionId: string): Promise<string[]> {
  const url = new URL(buildFrozenCensusArtifactPath(portalElectionId), getCaBaseUrl()).toString()
  const res = await fetch(url)
  if (!res.ok) {
    throw new Error(`Failed to fetch census snapshot: ${res.status} ${url}`)
  }
  const body = await res.json() as { commitments: string[] }
  if (!Array.isArray(body.commitments)) {
    throw new Error('Census snapshot missing commitments array')
  }
  return body.commitments
}

async function getOrBuildCensus(portalElectionId: string): Promise<{ census: CensusHandle; commitments: string[] }> {
  const cached = censusCache.get(portalElectionId)
  if (cached) return cached

  const commitments = await fetchSnapshot(portalElectionId)
  const cryptoCore = await loadPrebuiltCryptoCoreNodeModule()

  const commitmentsFlat = new Uint8Array(commitments.length * FR_BYTES)
  for (const [i, hex] of commitments.entries()) {
    commitmentsFlat.set(fieldHexToBytes(hex, `commitments[${i}]`), i * FR_BYTES)
  }

  const census = cryptoCore.Census.create(commitmentsFlat)
  const entry = { census, commitments }
  censusCache.set(portalElectionId, entry)
  return entry
}

function formatPath(census: CensusHandle, index: number): MerklePathEntry {
  const path = census.getPath(index)
  try {
    const commitment = bytesToFieldHex(path.commitment())
    const merkleRoot = bytesToFieldHex(path.merkleRoot())
    const siblingsFlat = path.siblingsFlat()
    const pathIndices = path.pathIndices()
    const depth = pathIndices.length

    const siblings: Array<{ hash: string; position: 'left' | 'right' }> = []
    for (let i = 0; i < depth; i++) {
      siblings.push({
        hash: bytesToFieldHex(siblingsFlat.slice(i * FR_BYTES, (i + 1) * FR_BYTES)),
        position: pathIndices[i] === 0 ? 'right' : 'left',
      })
    }
    return { commitment, merkleRoot, siblings, depth }
  } finally {
    path.free?.()
  }
}

// Fisher-Yates shuffle so response order doesn't reveal which index is real.
function shuffle<T>(arr: T[]): void {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
}

export async function batchMerklePaths(
  portalElectionId: string,
  indices: number[],
): Promise<BatchMerklePathsResponse> {
  const { census } = await getOrBuildCensus(portalElectionId)
  const leafCount = census.leafCount()

  for (const idx of indices) {
    if (!Number.isInteger(idx) || idx < 0 || idx >= leafCount) {
      throw new RangeError(`Index ${idx} is out of range [0, ${leafCount - 1}]`)
    }
  }

  const paths = indices.map(idx => formatPath(census, idx))
  shuffle(paths)

  const merkleRoot = bytesToFieldHex(census.root())
  return { paths, merkleRoot }
}

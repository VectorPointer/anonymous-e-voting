import { createHash } from 'node:crypto'
import type { InternalElectionConfig, InternalElectionStateValue } from '../../../../Shared/internal-api/contracts.js'
import type { OnChainElectionState, ReadyElectionArtifactsConfig } from '../../types/index.js'
import { env } from '../../config/env.js'

interface ElectionConfigSource {
  id: string
  state: string
  updatedAt: Date
}

const INTERNAL_ELECTION_STATES = new Set<InternalElectionStateValue>([
  'SETUP',
  'REGISTRATION',
  'VOTING',
  'TALLYING',
  'CLOSED',
])

function toInternalElectionState(state: string): InternalElectionStateValue {
  if (INTERNAL_ELECTION_STATES.has(state as InternalElectionStateValue)) {
    return state as InternalElectionStateValue
  }
  throw new Error(`Invalid internal election state: ${state}`)
}

function resolveAssetUrl(assetRef: string): string {
  if (/^https?:\/\//.test(assetRef)) {
    return assetRef
  }
  const base = env.INTERNAL_PUBLIC_BASE_URL ?? env.PUBLIC_BASE_URL ?? `http://localhost:${env.PORT}`
  return new URL(assetRef, base.replace(/\/$/, '') + '/').toString()
}

export function buildInternalElectionConfig(
  election: ElectionConfigSource,
  artifacts: ReadyElectionArtifactsConfig,
  onChainState: OnChainElectionState,
): InternalElectionConfig {
  const chainId = parseInt(onChainState.chainId, 10)
  if (!Number.isInteger(chainId) || chainId < 1) {
    throw new Error(`Invalid chainId in onChainState: ${onChainState.chainId}`)
  }

  return {
    portalElectionId:   election.id,
    state:              toInternalElectionState(election.state),
    chainRef:           onChainState.chainRef,
    electionAddress:    onChainState.electionContract,
    chainId,
    voteKeysBundleUrl:  resolveAssetUrl(artifacts.voteKeysBundleUrl),
    voteKeysBundleHash: artifacts.voteKeysBundleHash,
  }
}

export function computeElectionConfigETag(
  election: ElectionConfigSource,
  artifacts: ReadyElectionArtifactsConfig,
  onChainState: OnChainElectionState,
): string {
  const fingerprint = [
    election.updatedAt.toISOString(),
    election.state,
    onChainState.chainRef,
    onChainState.chainId,
    onChainState.electionContract,
    artifacts.voteKeysBundleHash,
  ].join('|')
  return `"${createHash('sha256').update(fingerprint).digest('hex').slice(0, 16)}"`
}

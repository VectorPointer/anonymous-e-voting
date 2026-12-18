import { BadRequestError } from '../../lib/errors.js'
import { MAX_CANDIDATES } from '../../../../Shared/crypto/protocol.js'
import type { CensusSnapshotStatus, ElectionArtifactsConfig, OnChainElectionState } from '../../types/index.js'

interface ElectionStateGuardRecord {
  options: string[]
  rosterCount: number
  registeredVotersCount: number
  artifactsConfig: ElectionArtifactsConfig | null
  onChainState?: OnChainElectionState | null
  dkgImported?: boolean
  merkleRoot?: string | null
  snapshotHash?: string | null
  censusSnapshotStatus?: CensusSnapshotStatus
}

function missingArtifactsMessage(artifactsConfig: ElectionArtifactsConfig | null): string {
  if (!artifactsConfig) {
    return 'artifactsConfig'
  }

  if (artifactsConfig.status === 'pending') {
    return 'artifactsConfig (preparation pending)'
  }

  if (artifactsConfig.buildError) {
    return `artifactsConfig (${artifactsConfig.buildError})`
  }

  return 'artifactsConfig'
}

function hasConfiguredAddress(value: string | null | undefined): boolean {
  return typeof value === 'string' && /^0x[a-fA-F0-9]{40}$/.test(value)
}

export function assertReadyForRegistration(election: ElectionStateGuardRecord): void {
  const missingPrerequisites: string[] = []

  if (election.rosterCount < 1) {
    missingPrerequisites.push('rosterCount (upload a CSV census first)')
  }

  if (!election.artifactsConfig || election.artifactsConfig.status !== 'ready') {
    missingPrerequisites.push(missingArtifactsMessage(election.artifactsConfig))
  }

  if (missingPrerequisites.length > 0) {
    throw new BadRequestError(
      `Election is not ready to enter REGISTRATION. Missing prerequisites: ${missingPrerequisites.join(', ')}`,
    )
  }
}

export function assertReadyForVoting(election: ElectionStateGuardRecord): void {
  const missingPrerequisites: string[] = []

  if (!election.artifactsConfig || election.artifactsConfig.status !== 'ready') {
    missingPrerequisites.push(missingArtifactsMessage(election.artifactsConfig))
  }

  if (
    election.artifactsConfig
    && election.artifactsConfig.status === 'ready'
    && election.artifactsConfig.candidateCount !== MAX_CANDIDATES
  ) {
    missingPrerequisites.push(`artifactsConfig.candidateCount must equal fixed MAX_CANDIDATES (${MAX_CANDIDATES})`)
  }

  if (!election.dkgImported) {
    missingPrerequisites.push('dkgArtifact (the trustee DKG ceremony must be imported before voting can open)')
  }

  if (!election.artifactsConfig?.tallyPublicKey) {
    missingPrerequisites.push('tallyPublicKey (DKG ceremony must complete before voting can open)')
  }

  if (!hasConfiguredAddress(election.onChainState?.electionContract)) {
    missingPrerequisites.push('electionContract (deploy and import the voting contract before opening voting)')
  }

  if (!hasConfiguredAddress(election.onChainState?.verifierContract)) {
    missingPrerequisites.push('verifierContract (deploy and import the verifier contract before opening voting)')
  }

  if (!election.onChainState?.snapshotAnchor) {
    missingPrerequisites.push('snapshotAnchor (import the deployed contract anchor before opening voting)')
  }

  if (election.registeredVotersCount < 1) {
    missingPrerequisites.push('registeredVotersCount (no voters have registered commitments)')
  }

  if (!election.merkleRoot) {
    missingPrerequisites.push('merkleRoot')
  }

  if (!election.snapshotHash) {
    missingPrerequisites.push('snapshotHash')
  }

  if (election.merkleRoot && election.snapshotHash && !election.censusSnapshotStatus?.anchored) {
    missingPrerequisites.push(
      election.censusSnapshotStatus?.reason
        ? `censusSnapshotAnchor (${election.censusSnapshotStatus.reason})`
        : 'censusSnapshotAnchor (frozen census must be verified on-chain before voting can open)',
    )
  }

  if (missingPrerequisites.length > 0) {
    throw new BadRequestError(
      `Election is not ready to enter VOTING. Missing prerequisites: ${missingPrerequisites.join(', ')}`,
    )
  }
}

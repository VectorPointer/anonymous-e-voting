import { Alert, Button, Section } from '../../../../components'
import { useElectionMutations } from '../../../../hooks'
import type { Election } from '../../../../types'
import { CensusUploadForm } from '../CensusUploadForm'
import { HashField } from '../HashField'

type Mutations = ReturnType<typeof useElectionMutations>

interface Props {
  election: Election
  mutations: Mutations
  openConfirm: (title: string, message: string, confirmLabel: string, variant: 'danger' | 'primary', onConfirm: () => void) => void
}

export function AdminCensusTab({ election, mutations, openConfirm }: Props)
{
  const rosterResult = mutations.uploadRosterMutation.data
  const rosterError = mutations.uploadRosterMutation.error instanceof Error
    ? mutations.uploadRosterMutation.error.message
    : null

  const isFrozen = Boolean(election.snapshotHash && election.merkleRoot)
  const snapshotStatus = election.censusSnapshotStatus

  return (
    <div className="space-y-6">
      {election.state === 'SETUP' && (
        <Section title="Voter census">
          <div className="space-y-4">
            <p className="text-sm leading-6 text-zinc-400">
              Upload a CSV file with voter credentials in <code className="rounded bg-white/5 px-1 py-0.5 text-xs text-zinc-300">user;code</code> format (one row per voter, no header).
              The credentials are securely stored with the Certificate Authority.
            </p>

            {rosterResult && (
              <Alert variant="success">
                Census updated: {rosterResult.inserted} voters loaded successfully.
              </Alert>
            )}

            <CensusUploadForm
              isUploading={mutations.uploadRosterMutation.isPending}
              error={rosterError}
              onUpload={(file) => mutations.uploadRosterMutation.mutate(file)}
            />
          </div>
        </Section>
      )}

      {election.state === 'REGISTRATION' && (
        <Section title="Census snapshot">
          <div className="space-y-4">
            {isFrozen ? (
              <>
                {snapshotStatus.anchored ? (
                  <Alert variant="success">
                    Census is frozen and anchored on-chain with {election.registeredVotersCount} registered voter{election.registeredVotersCount !== 1 ? 's' : ''}. Voters can prepare credentials against the canonical contract anchor.
                  </Alert>
                ) : snapshotStatus.state === 'INVALID' ? (
                  <Alert variant="error">
                    <span>{snapshotStatus.reason}</span>
                  </Alert>
                ) : (
                  <Alert variant="info">
                    Census is frozen. Waiting for the on-chain anchor to be registered...
                  </Alert>
                )}
                {!election.dkgStatus.imported && (
                  <Alert variant="info">
                    Waiting for the DKG ceremony artifact to be imported before voting can start.
                  </Alert>
                )}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <HashField label="Merkle root" value={election.merkleRoot} />
                  <HashField label="Snapshot hash" value={election.snapshotHash} />
                </div>
              </>
            ) : (
              <>
                <p className="text-sm leading-6 text-zinc-400">
                  Freeze the census to stop accepting new registrations and publish the canonical snapshot.
                  Voters will then be able to derive their voting credentials locally.
                </p>

                {!election.dkgStatus.imported && (
                  <Alert variant="warning">
                    The DKG ceremony has not been completed yet. Run <code className="rounded bg-white/5 px-1 py-0.5 text-xs text-zinc-300">npm run trustees dkg:start</code> before freezing the census.
                  </Alert>
                )}

                {election.registeredVotersCount < 1 && (
                  <Alert variant="warning">
                    No voters have registered yet. Freeze will be available once at least one voter registers.
                  </Alert>
                )}

                {mutations.freezeCensusMutation.error && (
                  <Alert>
                    {mutations.freezeCensusMutation.error instanceof Error
                      ? mutations.freezeCensusMutation.error.message
                      : 'Failed to freeze census'}
                  </Alert>
                )}

                <Button
                  onClick={() => openConfirm(
                    'Freeze census',
                    `This will freeze the census with ${election.registeredVotersCount} registered voter${election.registeredVotersCount !== 1 ? 's' : ''} and publish the snapshot. No new registrations will be accepted after this. Continue?`,
                    'Freeze census',
                    'primary',
                    () => mutations.freezeCensusMutation.mutate(),
                  )}
                  disabled={!election.dkgStatus.imported || election.registeredVotersCount < 1}
                  isLoading={mutations.freezeCensusMutation.isPending}
                  loadingText="Freezing census..."
                >
                  Freeze census
                </Button>
              </>
            )}
          </div>
        </Section>
      )}

      {['VOTING', 'TALLYING', 'CLOSED'].includes(election.state) && isFrozen && (
        <Section title="Census snapshot">
          <div className="space-y-4">
            {snapshotStatus.anchored && (
              <Alert variant="success">
                {`Census snapshot is anchored on-chain with ${election.registeredVotersCount} registered voter${election.registeredVotersCount !== 1 ? 's' : ''}.`}
              </Alert>
            )}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <HashField label="Merkle root" value={election.merkleRoot} />
              <HashField label="Snapshot hash" value={election.snapshotHash} />
            </div>
            {snapshotStatus.anchor && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <HashField label="Anchor tx" value={snapshotStatus.anchor.txHash} />
                <HashField label="Voting contract" value={snapshotStatus.anchor.electionContract} />
              </div>
            )}
          </div>
        </Section>
      )}
    </div>
  )
}

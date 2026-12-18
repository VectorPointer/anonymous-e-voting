import { Alert, Section } from '../../../../components'
import { formatEuropeanDateTime } from '../../../../lib/dates'
import type { Election } from '../../../../types'
import { HashField } from '../HashField'

interface Props {
  election: Election
}

export function AdminCryptoTab({ election }: Props)
{
  const cryptoArtifacts = election.artifactsConfig

  return (
    <div className="space-y-6">
      <Section title="Key ceremony (DKG)">
        {election.dkgStatus.imported ? (
          <div className="space-y-4">
            <Alert variant="success">
              Distributed key generation complete. The {election.dkgStatus.threshold}-of-{election.dkgStatus.trusteeCount} threshold scheme is active.
            </Alert>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <HashField label="Ceremony" value={election.dkgStatus.ceremonyId} />
              <HashField label="Scheme" value={`${election.dkgStatus.threshold}-of-${election.dkgStatus.trusteeCount}`} mono={false} />
              <HashField label="Completed" value={election.dkgStatus.completedAt ? formatEuropeanDateTime(election.dkgStatus.completedAt) : null} mono={false} />
              <HashField label="Imported" value={election.dkgStatus.importedAt ? formatEuropeanDateTime(election.dkgStatus.importedAt) : null} mono={false} />
            </div>
            {election.dkgStatus.trustees && (
              <div className="rounded-xl border border-white/8 bg-[#0b0b0c] p-4">
                <p className="mb-2 text-xs uppercase tracking-wide text-zinc-500">Trustees</p>
                <div className="space-y-1">
                  {election.dkgStatus.trustees.map((t) => (
                    <p key={t.trusteeId} className="text-sm text-zinc-300">
                      <span className="font-mono text-xs text-zinc-600">{t.trusteeIndex}.</span> {t.trusteeId}
                    </p>
                  ))}
                </div>
              </div>
            )}
            <HashField label="Artifact hash" value={election.dkgStatus.artifactHash} />
          </div>
        ) : (
          <div className="space-y-3">
            <Alert variant="warning">The key ceremony has not been completed yet.</Alert>
            <p className="text-sm text-zinc-400">
              The distributed key generation (DKG) ceremony must be run by the trustees before voting can begin.
              The ceremony produces a shared encryption key that protects vote secrecy.
            </p>
            <HashField label="Election ID for ceremony" value={election.portalElectionId} />
          </div>
        )}
      </Section>

      <Section title="Cryptographic artifacts">
        <div className="space-y-4">
          {cryptoArtifacts?.status === 'ready' ? (
            <Alert variant="success">
              All cryptographic artifacts are ready from the fixed precompiled circuit.
            </Alert>
          ) : cryptoArtifacts?.status === 'pending' ? (
            <Alert variant="info">
              Cryptographic artifacts are being prepared from the fixed MAX ballot. This runs in the background without recompiling Rust per election.
            </Alert>
          ) : (
            <Alert variant="warning">
              Artifacts are not ready. The election cannot proceed until artifact preparation completes.
            </Alert>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <HashField label="Status" value={cryptoArtifacts?.status ?? 'pending'} mono={false} />
            <HashField label="Spec" value={cryptoArtifacts?.specId ?? 'Not generated yet'} />
            <HashField
              label="Candidates"
              value={`${election.options.length} active / ${cryptoArtifacts?.candidateCount ?? election.options.length} circuit slots`}
              mono={false}
            />
            <HashField
              label="Merkle depth / capacity"
              value={
                cryptoArtifacts?.merkleTreeDepth !== undefined && cryptoArtifacts?.merkleTreeDepth !== null
                  ? `${cryptoArtifacts.merkleTreeDepth} / ${cryptoArtifacts.merkleTreeCapacity ?? 'n/a'}`
                  : 'Pending artifact preparation'
              }
              mono={false}
            />
          </div>

          <div className="rounded-xl border border-white/8 bg-[#0b0b0c] p-4">
            <p className="mb-1 text-xs uppercase tracking-wide text-zinc-500">Tally public key</p>
            {cryptoArtifacts?.tallyPublicKey ? (
              <>
                <p className="mt-1 break-all font-mono text-xs text-zinc-200">{cryptoArtifacts.tallyPublicKey}</p>
                {!election.dkgStatus.imported && (
                  <p className="mt-2 text-xs text-amber-400">
                    This is a provisional backend-generated fallback key used while preparing registration artifacts. Voting must remain blocked until a real DKG artifact is imported.
                  </p>
                )}
              </>
            ) : (
              <p className="mt-1 text-sm text-amber-400">Not available yet. A DKG ceremony must complete before voting can open.</p>
            )}
          </div>

          {cryptoArtifacts?.preparedAt && (
            <p className="text-xs text-zinc-500">
              Prepared at {formatEuropeanDateTime(cryptoArtifacts.preparedAt)}.
            </p>
          )}

          {cryptoArtifacts?.buildError && <Alert>{cryptoArtifacts.buildError}</Alert>}
        </div>
      </Section>
    </div>
  )
}

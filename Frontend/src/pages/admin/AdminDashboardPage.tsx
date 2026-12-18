import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Button, Alert, Spinner, ConfirmDialog,
  Navbar, PageLayout,
  AdminElectionCard, VoterElectionCard, AuditorElectionCard,
} from '../../components'
import { useAuthGuard, useElectionMutations, useMyElections } from '../../hooks'
import { APP_ROUTES } from '../../lib/routes'
import type { AdminElectionSummary } from '../../types'

// ──────────────────────────────────────────────────────────
// AdminDashboardPage — unified dashboard showing all roles
// ──────────────────────────────────────────────────────────

function ManagedElectionCard({ election }: { election: AdminElectionSummary })
{
  const [isArchiveDialogOpen, setArchiveDialogOpen] = useState(false)
  const { archiveMutation } = useElectionMutations(election.portalElectionId)

  const canArchive = election.isCreator
  const archiveDisabledReason = !election.isCreator
    ? 'Only the election creator can archive it.'
    : null
  const archiveError = archiveMutation.error instanceof Error
    ? archiveMutation.error.message
    : archiveMutation.error
      ? 'Failed to archive election'
      : null

  return (
    <div className="space-y-3">
      <AdminElectionCard
        election={election}
        action={(
          <div className="flex flex-col items-end gap-1.5">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={!canArchive}
              title={archiveDisabledReason ?? undefined}
              onClick={() => setArchiveDialogOpen(true)}
              isLoading={archiveMutation.isPending}
              loadingText="Archiving..."
            >
              Archive election
            </Button>
            {archiveDisabledReason && (
              <p className="text-right text-[11px] text-zinc-500">
                {archiveDisabledReason}
              </p>
            )}
          </div>
        )}
      />

      {archiveError && <Alert>{archiveError}</Alert>}

      <ConfirmDialog
        open={isArchiveDialogOpen}
        title="Archive election"
        message={`Archive "${election.title}"? It will stop appearing in the frontend.`}
        confirmLabel="Archive election"
        cancelLabel="Cancel"
        variant="primary"
        isLoading={archiveMutation.isPending}
        onCancel={() =>
        {
          if (!archiveMutation.isPending)
          {
            setArchiveDialogOpen(false)
          }
        }}
        onConfirm={() =>
        {
          archiveMutation.mutate(undefined, {
            onSuccess: () => setArchiveDialogOpen(false),
          })
        }}
      />
    </div>
  )
}

export function AdminDashboardPage()
{
  // === BASE CASE
  const navigate = useNavigate()
  const { isAuthenticated } = useAuthGuard()

  const { data, isLoading, error } = useMyElections(isAuthenticated)

  if (!isAuthenticated)
  {
    return null
  }

  // === GENERAL CASE
  return (
    <PageLayout navbar={<Navbar variant="dashboard" />}>
      <div className="mb-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div className="space-y-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.34em] text-zinc-500">Workspace</p>
          <h1 className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">Your election workspace</h1>
          <p className="max-w-2xl text-sm leading-6 text-zinc-400">
            Create, configure and monitor elections from a single professional workspace.
          </p>
        </div>
        <Button onClick={() => navigate(APP_ROUTES.newElection)}>
          + Create election
        </Button>
      </div>

      {isLoading && <Spinner text="Loading elections..." inline />}

      {error && (
        <Alert>
          {error instanceof Error ? error.message : 'Failed to load elections'}
        </Alert>
      )}

      {data && (
        <div className="space-y-8">
          {data.asAdmin.length > 0 && (
            <section>
              <h2 className="mb-4 text-sm font-medium uppercase tracking-wide text-zinc-400">Managed by you</h2>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {data.asAdmin.map((election) => (
                  <ManagedElectionCard key={election.portalElectionId} election={election} />
                ))}
              </div>
            </section>
          )}

          {data.asVoter.length > 0 && (
            <section>
              <h2 className="mb-4 text-sm font-medium uppercase tracking-wide text-zinc-400">As voter</h2>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {data.asVoter.map((election) => (
                  <VoterElectionCard key={election.portalElectionId} election={election} />
                ))}
              </div>
            </section>
          )}

          {data.asAuditor.length > 0 && (
            <section>
              <h2 className="mb-4 text-sm font-medium uppercase tracking-wide text-zinc-400">As auditor</h2>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {data.asAuditor.map((election) => (
                  <AuditorElectionCard key={election.portalElectionId} election={election} />
                ))}
              </div>
            </section>
          )}

          {data.asAdmin.length === 0 && data.asVoter.length === 0 && data.asAuditor.length === 0 && (
            <div className="text-center py-16 space-y-4">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-900/50">
                <svg className="h-7 w-7 text-zinc-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
                </svg>
              </div>
              <div>
                <p className="text-sm font-medium text-zinc-300">No elections yet</p>
                <p className="mt-1 text-sm text-zinc-500">Create your first election to get started.</p>
              </div>
              <button
                onClick={() => navigate(APP_ROUTES.newElection)}
                className="rounded-xl bg-white px-5 py-2 text-sm font-medium text-black transition-colors hover:bg-zinc-200"
              >
                Create election
              </button>
            </div>
          )}
        </div>
      )}
    </PageLayout>
  )
}

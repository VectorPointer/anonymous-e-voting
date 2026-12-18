import { useState } from 'react'
import { useParams } from 'react-router-dom'
import {
  Alert,
  ConfirmDialog,
  Navbar,
  PageLayout,
  Spinner,
  StateBadge,
} from '../../components'
import { AccessDeniedPage } from '../index'
import {
  useAuthGuard,
  useElection,
  useElectionAccess,
  useElectionMutations,
} from '../../hooks'
import {
  AdminTabBar,
  AdminOverviewTab,
  AdminConfigurationTab,
  AdminTeamTab,
  AdminCensusTab,
  AdminCryptoTab,
} from './components'
import type { AdminTab } from './components'
import { APP_ROUTES } from '../../lib/routes'
import type { ElectionState } from '../../types'

type ConfirmVariant = 'danger' | 'primary'

interface ConfirmState {
  open: boolean
  title: string
  message: string
  confirmLabel: string
  variant: ConfirmVariant
  onConfirm: () => void
}

const INITIAL_CONFIRM: ConfirmState = {
  open: false,
  title: '',
  message: '',
  confirmLabel: 'Confirm',
  variant: 'primary',
  onConfirm: () => {},
}

function getErrorMessage(error: unknown, fallback: string): string
{
  if (error instanceof Error) return error.message
  if (typeof error === 'string') return error
  return fallback
}

export function AdminElectionPage()
{
  const { electionId } = useParams<{ electionId: string }>()
  const { isAuthenticated } = useAuthGuard()

  const accessQuery = useElectionAccess(electionId, 'admin', isAuthenticated)
  const hasAdminAccess = accessQuery.hasAccess
  const adminSummary = accessQuery.data?.asAdmin.find((entry) => entry.portalElectionId === electionId)

  const electionQuery = useElection(electionId, isAuthenticated && hasAdminAccess)
  const mutations = useElectionMutations(electionId)

  const [activeTab, setActiveTab] = useState<AdminTab>('overview')
  const [confirmDialog, setConfirmDialog] = useState<ConfirmState>(INITIAL_CONFIRM)

  const actionError =
    mutations.transitionMutation.error
    ?? mutations.archiveMutation.error
    ?? mutations.addRoleMutation.error
    ?? mutations.removeRoleMutation.error
    ?? mutations.freezeCensusMutation.error

  function openConfirm(
    title: string,
    message: string,
    confirmLabel: string,
    variant: ConfirmVariant,
    onConfirm: () => void,
  )
  {
    setConfirmDialog({ open: true, title, message, confirmLabel, variant, onConfirm })
  }

  function closeConfirm()
  {
    setConfirmDialog((prev) => ({ ...prev, open: false }))
  }

  if (!isAuthenticated) return null

  if (accessQuery.isResolvingAccess) {
    return <Spinner text="Checking election access..." />
  }

  if (accessQuery.error) {
    return (
      <div className="min-h-screen bg-black flex items-center justify-center px-6">
        <Alert>{getErrorMessage(accessQuery.error, 'Failed to verify access')}</Alert>
      </div>
    )
  }

  if (!hasAdminAccess) return <AccessDeniedPage />

  const election = electionQuery.data

  return (
    <PageLayout
      navbar={<Navbar variant="detail" backHref={APP_ROUTES.workspace} backLabel="← Workspace" />}
      maxWidth="4xl"
    >
      <ConfirmDialog
        open={confirmDialog.open}
        title={confirmDialog.title}
        message={confirmDialog.message}
        confirmLabel={confirmDialog.confirmLabel}
        variant={confirmDialog.variant}
        isLoading={
          mutations.transitionMutation.isPending
          || mutations.archiveMutation.isPending
          || mutations.freezeCensusMutation.isPending
        }
        onConfirm={() => {
          confirmDialog.onConfirm()
          closeConfirm()
        }}
        onCancel={closeConfirm}
      />

      {electionQuery.isLoading && <Spinner text="Loading election..." inline />}

      {electionQuery.error && (
        <Alert>{getErrorMessage(electionQuery.error, 'Failed to load election')}</Alert>
      )}

      {election && (
        <div className="space-y-6">
          <div className="space-y-3">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start sm:gap-4">
              <div className="min-w-0">
                <p className="mb-1 text-xs uppercase tracking-[0.24em] text-zinc-500">Election workspace</p>
                <h1 className="truncate text-xl font-semibold text-white sm:text-2xl">{election.title}</h1>
              </div>
              <StateBadge state={election.state as ElectionState} className="px-2.5 py-1 shrink-0" />
            </div>
            {election.description && <p className="text-sm text-zinc-400">{election.description}</p>}
          </div>

          {actionError && (
            <Alert>{getErrorMessage(actionError, 'An error occurred')}</Alert>
          )}

          <AdminTabBar active={activeTab} onChange={setActiveTab} />

          <div>
            {activeTab === 'overview' && (
              <AdminOverviewTab
                election={election}
                mutations={mutations}
                openConfirm={openConfirm}
              />
            )}
            {activeTab === 'configuration' && (
              <AdminConfigurationTab
                election={election}
                isCreator={adminSummary?.isCreator ?? false}
                mutations={mutations}
                openConfirm={openConfirm}
              />
            )}
            {activeTab === 'team' && (
              <AdminTeamTab electionId={election.portalElectionId} mutations={mutations} />
            )}
            {activeTab === 'census' && (
              <AdminCensusTab
                election={election}
                mutations={mutations}
                openConfirm={openConfirm}
              />
            )}
            {activeTab === 'crypto' && (
              <AdminCryptoTab election={election} />
            )}
          </div>
        </div>
      )}
    </PageLayout>
  )
}

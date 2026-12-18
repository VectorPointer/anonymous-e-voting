import { useNavigate } from 'react-router-dom'
import { Navbar, PageLayout, Section } from '../../components'
import { useAuthGuard, useElectionMutations } from '../../hooks'
import { ElectionSetupForm } from './components'
import { APP_ROUTES } from '../../lib/routes'

export function AdminCreateElectionPage()
{
  const navigate = useNavigate()
  const { isAuthenticated } = useAuthGuard()
  const { createMutation } = useElectionMutations(undefined)

  if (!isAuthenticated)
  {
    return null
  }

  const mutationError = createMutation.error instanceof Error
    ? createMutation.error.message
    : createMutation.error
      ? 'Failed to create election'
      : null

  return (
    <PageLayout
      navbar={<Navbar variant="detail" backHref={APP_ROUTES.workspace} backLabel="← Workspace" />}
      maxWidth="4xl"
    >
      <div className="space-y-8">
        <div className="space-y-4">
          <div className="inline-flex items-center rounded-full border border-white/10 bg-white/5 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.28em] text-zinc-300">
            New election
          </div>
          <div className="space-y-3">
            <h1 className="max-w-3xl text-3xl font-semibold tracking-tight text-white sm:text-4xl">
              Create an election with a clean and professional setup.
            </h1>
            <p className="max-w-2xl text-sm leading-6 text-zinc-400">
              Define the essentials first: title, schedule, options and the CSV-based voter onboarding flow.
              The census upload and crypto artifact preparation continue in the next step under backend orchestration.
            </p>
          </div>
        </div>

        <Section title="Election form">
          <ElectionSetupForm
            isSaving={createMutation.isPending}
            error={mutationError}
            submitLabel="Create election"
            loadingLabel="Creating..."
            onSubmit={(input) =>
            {
              createMutation.mutate(input, {
                onSuccess: (election) => navigate(APP_ROUTES.election(election.portalElectionId)),
              })
            }}
          />
        </Section>
      </div>
    </PageLayout>
  )
}

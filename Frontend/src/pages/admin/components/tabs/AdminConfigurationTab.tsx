import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, Section } from '../../../../components'
import { useElectionMutations } from '../../../../hooks'
import { APP_ROUTES } from '../../../../lib/routes'
import { formatEuropeanDateTime } from '../../../../lib/dates'
import type { Election } from '../../../../types'
import { ElectionSetupForm } from '../ElectionSetupForm'

type Mutations = ReturnType<typeof useElectionMutations>

interface Props {
  election: Election
  isCreator: boolean
  mutations: Mutations
  openConfirm: (title: string, message: string, confirmLabel: string, variant: 'danger' | 'primary', onConfirm: () => void) => void
}

export function AdminConfigurationTab({ election, isCreator, mutations, openConfirm }: Props)
{
  const navigate = useNavigate()
  const [hasSubmittedConfig, setHasSubmittedConfig] = useState(false)

  const configurationError = hasSubmittedConfig && mutations.updateMutation.error
    ? (mutations.updateMutation.error instanceof Error
      ? mutations.updateMutation.error.message
      : 'Failed to save the election configuration')
    : null
  const archiveDisabledReason = !isCreator
    ? 'Only the election creator can archive it.'
    : null

  const voterLink = `${window.location.origin}${APP_ROUTES.voterElection(election.portalElectionId)}`

  return (
    <div className="space-y-6">
      {election.state === 'SETUP' ? (
        <Section title="Election configuration">
          <ElectionSetupForm
            key={`${election.portalElectionId}:${election.updatedAt}`}
            initialValues={election}
            isSaving={mutations.updateMutation.isPending && hasSubmittedConfig}
            error={configurationError}
            onSubmit={(input) => {
              setHasSubmittedConfig(true)
              mutations.updateMutation.mutate(input)
            }}
          />
        </Section>
      ) : (
        <Section title="Election configuration">
          <div className="space-y-4">
            <div className="space-y-1.5">
              {(election.options as string[]).map((option, index) => (
                <div key={index} className="flex items-center gap-2 text-sm text-zinc-300">
                  <span className="w-5 text-right font-mono text-xs text-zinc-600">{index + 1}.</span>
                  <span>{option}</span>
                </div>
              ))}
            </div>
            <div className="rounded-xl border border-white/8 bg-[#0b0b0c] p-4">
              <p className="mb-1 text-xs uppercase tracking-wide text-zinc-500">Voter access</p>
              <p className="text-sm text-white">CSV roster</p>
              <p className="mt-1 text-xs text-zinc-500">Voters are incorporated from a CSV roster.</p>
            </div>
            <p className="text-xs text-zinc-600">Configuration is locked once the setup phase ends.</p>
          </div>
        </Section>
      )}

      <Section title="Voter link">
        <div className="space-y-3">
          <p className="text-sm text-zinc-400">
            Share this link with voters. No account is needed to vote — access is controlled by the credentials in the census CSV.
          </p>
          <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center">
            <code className="min-w-0 flex-1 truncate rounded-xl border border-white/10 bg-[#0b0b0c] px-3 py-2 text-xs text-zinc-400 sm:text-sm">
              {voterLink}
            </code>
            <Button
              variant="secondary"
              onClick={() => navigator.clipboard.writeText(voterLink)}
              className="shrink-0"
            >
              Copy link
            </Button>
          </div>
        </div>
      </Section>

      <Section title="Metadata">
        <div className="space-y-1 text-xs text-zinc-500">
          <p>ID: <span className="font-mono text-zinc-400">{election.portalElectionId}</span></p>
          <p>Tier: {election.tier}</p>
          <p>Created: {formatEuropeanDateTime(election.createdAt)}</p>
        </div>
      </Section>

      <Section title="Archive">
        <p className="mb-3 text-sm text-zinc-400">
          Archived elections stop appearing in the frontend workspace and access flows.
        </p>
        <Button
          variant="secondary"
          disabled={!isCreator}
          title={archiveDisabledReason ?? undefined}
          onClick={() => openConfirm(
            'Archive election',
            'Archive this election? It will stop appearing in the frontend.',
            'Archive election',
            'primary',
            () => mutations.archiveMutation.mutate(undefined, {
              onSuccess: () => navigate(APP_ROUTES.workspace),
            }),
          )}
          isLoading={mutations.archiveMutation.isPending}
          loadingText="Archiving..."
        >
          Archive election
        </Button>
        {archiveDisabledReason && (
          <p className="mt-2 text-xs text-zinc-500">{archiveDisabledReason}</p>
        )}
      </Section>
    </div>
  )
}

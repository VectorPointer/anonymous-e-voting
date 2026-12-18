import { useEffect, useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { QRCodeSVG } from 'qrcode.react'
import { Alert, Button, InfoCard, ResultsBar, Section } from '../../../../components'
import { QUERY_KEYS, useElectionResults, useElectionMutations } from '../../../../hooks'
import { useElectionJobMutations, useElectionJobs, useJobLogs } from '../../../../hooks/useElectionJobs'
import { formatEuropeanDateTime } from '../../../../lib/dates'
import { APP_ROUTES } from '../../../../lib/routes'
import type { Election } from '../../../../types'
import type { AdminJob } from '../../../../clients/adminJobsClient'
import { PublishResultsForm } from '../PublishResultsForm'

type Mutations = ReturnType<typeof useElectionMutations>

interface TransitionSpec {
  action: 'open-registration' | 'open' | 'close'
  label: string
  confirm: string
  description: string
}

const NEXT_TRANSITION: Record<string, TransitionSpec> = {
  SETUP: {
    action: 'open-registration',
    label: 'Open registration',
    confirm: 'This will lock the election configuration and allow voters to register their identities. This action cannot be undone. Continue?',
    description: 'Lock the configuration and open the voter registration window.',
  },
  REGISTRATION: {
    action: 'open',
    label: 'Open voting',
    confirm: 'This will freeze the census, build the Merkle tree, and open the voting period. No more registrations will be accepted. Continue?',
    description: 'Freeze the census and start the voting period.',
  },
  VOTING: {
    action: 'close',
    label: 'Close voting',
    confirm: 'This will end the voting period. No more votes will be accepted after this point. Continue?',
    description: 'End the voting period and begin the tallying process.',
  },
}

interface Props {
  election: Election
  mutations: Mutations
  openConfirm: (title: string, message: string, confirmLabel: string, variant: 'danger' | 'primary', onConfirm: () => void) => void
}

function isActiveJob(job: AdminJob)
{
  return job.status === 'PENDING' || job.status === 'RUNNING'
}

function TallyJobPanel({ election }: { election: Election })
{
  const queryClient = useQueryClient()
  const jobsQuery = useElectionJobs(election.portalElectionId, election.state === 'TALLYING')
  const jobMutations = useElectionJobMutations(election.portalElectionId)
  const [preferredJobId, setPreferredJobId] = useState<string | null>(null)

  const publishTallyJobs = useMemo(() =>
    [...(jobsQuery.data ?? [])]
      .filter((job) => job.kind === 'PUBLISH_TALLY')
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt)),
  [jobsQuery.data])

  const activeJob = publishTallyJobs.find(isActiveJob) ?? null
  const latestJob = activeJob ?? publishTallyJobs[0] ?? null
  const selectedJobId = preferredJobId ?? latestJob?.id ?? null

  const jobLogs = useJobLogs(election.portalElectionId, selectedJobId)
  const shownJob = jobLogs.job ?? latestJob
  const logText = useMemo(() =>
    jobLogs.logs.map((entry) => entry.chunk).join('').trim(),
  [jobLogs.logs])

  useEffect(() => {
    if (!jobLogs.isTerminal) return

    void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.election(election.portalElectionId) })
    void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.electionResults(election.portalElectionId) })
    void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.myElections })
  }, [election.portalElectionId, jobLogs.isTerminal, queryClient])

  const startError = jobMutations.publishTally.error instanceof Error
    ? jobMutations.publishTally.error.message
    : null
  const jobsQueryError = jobsQuery.error instanceof Error ? jobsQuery.error.message : null
  const jobError = shownJob?.lastError ?? jobLogs.error ?? jobsQueryError
  const canStartTally = !election.results && !activeJob && !jobsQuery.isLoading

  return (
    <div className="space-y-4">
      {election.results ? (
        <Alert variant="success">
          Tally results are synchronized. The election can now be closed with the synchronized tally.
        </Alert>
      ) : (
        <Alert variant="info">
          Voting is closed. Start the tally job when the router and trustees are available; the result will appear here when the ceremony imports it.
        </Alert>
      )}

      {!election.results && election.tier === 'free' && (
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            onClick={() => jobMutations.publishTally.mutate(undefined, {
              onSuccess: (job) => setPreferredJobId(job.id),
            })}
            disabled={!canStartTally}
            isLoading={jobMutations.publishTally.isPending}
            loadingText="Starting..."
          >
            Start tally ceremony
          </Button>
          {shownJob && (
            <span className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-zinc-300">
              {shownJob.kind} / {shownJob.status}
            </span>
          )}
        </div>
      )}

      {(startError || jobError) && (
        <Alert>{startError ?? jobError}</Alert>
      )}

      {shownJob && (
        <div className="space-y-2">
          <p className="text-xs text-zinc-500">
            Attempt {shownJob.attempt}/{shownJob.maxAttempts}
          </p>
          <pre className="max-h-72 overflow-auto rounded-xl border border-white/[0.08] bg-black/40 p-3 text-xs leading-5 text-zinc-300">
            {logText || 'Waiting for job logs...'}
          </pre>
        </div>
      )}
    </div>
  )
}

export function AdminOverviewTab({ election, mutations, openConfirm }: Props)
{
  const transition = NEXT_TRANSITION[election.state]
  const cryptoArtifacts = election.artifactsConfig
  const resultsQuery = useElectionResults(election.portalElectionId, election.state === 'CLOSED')

  const blockedReasons = (() => {
    if (!transition) return null
    const reasons: string[] = []
    if (transition.action === 'open-registration') {
      if (!cryptoArtifacts || cryptoArtifacts.status !== 'ready') reasons.push('Crypto artifacts not ready')
      if (election.rosterCount < 1) reasons.push('No census roster uploaded')
    }
    if (transition.action === 'open') {
      if (!election.dkgStatus.imported) reasons.push('DKG artifact not imported yet')
      if (!cryptoArtifacts?.tallyPublicKey) reasons.push('Tally public key missing')
      if (!election.onChainState?.electionContract) reasons.push('Voting contract not imported yet')
      if (!election.onChainState?.verifierContract) reasons.push('Verifier contract not imported yet')
      if (!election.onChainState?.snapshotAnchor) reasons.push('On-chain census anchor not imported yet')
      if (!election.merkleRoot) reasons.push('Census not frozen')
      if (!election.snapshotHash) reasons.push('Snapshot hash missing')
      if (election.registeredVotersCount < 1) reasons.push('No voters have registered commitments')
    }
    return reasons.length > 0 ? reasons : null
  })()

  const registrationUrl = `${window.location.origin}${APP_ROUTES.voterRegister(election.portalElectionId)}`

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <InfoCard label="Census roster" value={String(election.rosterCount)} />
        <InfoCard label="Committed voters" value={String(election.registeredVotersCount)} />
        <InfoCard label="Votes cast" value={String(election.votesCount)} />
        <InfoCard label="Opens" value={formatEuropeanDateTime(election.openTime)} />
      </div>

      {(election.state === 'REGISTRATION' || election.state === 'VOTING') && (
        <Section title="Voter registration link">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
            <div className="shrink-0 rounded-xl bg-white p-3">
              <QRCodeSVG value={registrationUrl} size={160} />
            </div>
            <div className="flex flex-col gap-2 min-w-0">
              <p className="text-sm text-zinc-400">
                Share this link or QR code with voters so they can register their credentials.
              </p>
              <a
                href={registrationUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="break-all text-xs text-indigo-400 hover:text-indigo-300 underline underline-offset-2"
              >
                {registrationUrl}
              </a>
            </div>
          </div>
        </Section>
      )}

      {transition && (
        <Section title="Next step">
          <div className="space-y-3">
            <p className="text-sm text-zinc-400">{transition.description}</p>
            <Button
              onClick={() => openConfirm(
                transition.label,
                transition.confirm,
                transition.label,
                'primary',
                () => mutations.transitionMutation.mutate(transition.action),
              )}
              isLoading={mutations.transitionMutation.isPending}
              loadingText="Processing..."
              disabled={!!blockedReasons}
            >
              {transition.label}
            </Button>
            {blockedReasons && (
              <div className="rounded-xl border border-amber-900/40 bg-amber-950/20 p-3 space-y-1.5">
                <p className="text-xs font-medium text-amber-300">Prerequisites not met:</p>
                {blockedReasons.map((reason) => (
                  <p key={reason} className="text-xs text-amber-400/80 flex items-start gap-2">
                    <span className="shrink-0 mt-0.5 text-amber-600">{'\u2022'}</span>
                    {reason}
                  </p>
                ))}
              </div>
            )}
          </div>
        </Section>
      )}

      {election.state === 'TALLYING' && (
        <Section title="Finalize tally">
          <div className="space-y-5">
            <TallyJobPanel election={election} />
            <PublishResultsForm
              key={`publish:${election.portalElectionId}:${election.updatedAt}`}
              options={election.options as string[]}
              results={election.results}
              isSubmitting={mutations.publishResultsMutation.isPending}
              onSubmit={() => mutations.publishResultsMutation.mutate()}
            />
          </div>
        </Section>
      )}

      {election.state === 'CLOSED' && resultsQuery.data?.results && (
        <Section title="Results">
          <ResultsBar
            options={resultsQuery.data.options as string[]}
            results={resultsQuery.data.results}
            totalVotes={resultsQuery.data.votesCount}
          />
        </Section>
      )}

      {mutations.publishResultsMutation.error && (
        <Alert>
          {mutations.publishResultsMutation.error instanceof Error
            ? mutations.publishResultsMutation.error.message
            : 'Failed to publish results'}
        </Alert>
      )}
    </div>
  )
}

import { useState, useEffect } from 'react'
import { useParams, Link } from 'react-router-dom'
import { hasIdentity, loadReceipt } from '../../lib/storage'
import { useElection } from '../../hooks'
import { Button, Alert, Spinner } from '../../components'
import { APP_ROUTES } from '../../lib/routes'
import { VALIDATION } from '../../types'
import type { Election } from '../../types'
import { prepareBallot, submitBallot } from '../../use-cases/cast-vote'
import type { PreparedBallot } from '../../use-cases/cast-vote'
import { VoterFlowShell } from './components'

type VoteStep = 'loading' | 'already-voted' | 'select' | 'confirm' | 'preparing' | 'proving' | 'verifying' | 'submitting' | 'success' | 'error'

const PIPELINE_STEPS: Array<{ step: string; label: string; detail: string }> = [
  { step: 'preparing', label: 'Preparing ballot', detail: 'Loading your identity and election data' },
  { step: 'proving', label: 'Generating proof', detail: 'Creating your zero-knowledge proof (this may take a moment)' },
  { step: 'verifying', label: 'Verifying locally', detail: 'Double-checking the proof before submission' },
  { step: 'submitting', label: 'Submitting vote', detail: 'Sending your encrypted vote to the network' },
]

function getErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback
}

function isRelayerConnectivityError(message: string | null): boolean {
  if (!message) return false

  const normalized = message.toLowerCase()
  return normalized.includes('relayer')
    || normalized.includes('timed out')
    || normalized.includes('unable to reach')
    || normalized.includes('no internet')
}

function isStaleCredentialsError(message: string | null): boolean {
  return !!message && message.toLowerCase().includes('older frozen census')
}

export function VotePage()
{
  const { electionId } = useParams<{ electionId: string }>()

  const [selectedOption, setSelectedOption] = useState<number | null>(null)
  const [pin, setPin] = useState('')
  const [showPin, setShowPin] = useState(false)
  const [step, setStep] = useState<VoteStep>('loading')
  const [error, setError] = useState<string | null>(null)
  const [secretExists, setSecretExists] = useState<boolean | null>(null)
  const [progressTitle, setProgressTitle] = useState('')
  const [progressDetail, setProgressDetail] = useState('')
  const [preparedBallot, setPreparedBallot] = useState<PreparedBallot | null>(null)

  const electionQuery = useElection(electionId, !!electionId)
  const election: Election | null = electionQuery.data ?? null
  const isLoading = electionQuery.isLoading

  // Check if voter has a protected local identity and hasn't already voted
  useEffect(() =>
  {
    if (!electionId) return

    async function check()
    {
      const exists = await hasIdentity(electionId!)
      setSecretExists(exists)

      if (exists) {
        const receiptResult = await loadReceipt(electionId!)
        if (receiptResult.ok) {
          setStep('already-voted')
          return
        }
      }

      setStep(exists ? 'select' : 'select')
    }

    check()
  }, [electionId])

  // Loading
  if (isLoading || step === 'loading')
  {
    return <Spinner text="Loading election..." />
  }

  // Election not actually castable yet. We gate on effectiveState, not
  // state: while persisted state is VOTING the backend can still
  // downgrade it to CONFIGURING (relayer/contract/RPC not ready) or
  // SCHEDULED (before open time). Letting the voter through in those
  // windows would either waste a ZK proof on a submission the relayer
  // will reject, or commit a vote the relayer cannot publish.
  if (election && election.effectiveState !== 'VOTING')
  {
    const stage = election.effectiveState
    const copy = stage === 'SETUP' || stage === 'REGISTRATION'
      ? {
        title: 'Voting has not started',
        description: 'The voting period has not begun yet. Please check back later.',
      }
      : stage === 'SCHEDULED'
        ? {
          title: 'Voting opens soon',
          description: 'The voting window has not opened yet. This page will update automatically once it does.',
        }
        : stage === 'CONFIGURING'
          ? {
            title: 'Voting relay is coming online',
            description: 'The election is open, but the relayer or blockchain connection is not ready yet. This page checks again automatically.',
          }
          : stage === 'TALLYING'
            ? {
              title: 'Voting has ended',
              description: 'The voting period has ended. Results are being processed.',
            }
            : {
              title: 'Election is closed',
              description: 'The voting period has ended. Results are being processed.',
            }

    return (
      <VoterFlowShell
        eyebrow="Voting"
        title={copy.title}
        description={copy.description}
        backHref={APP_ROUTES.voterElection(electionId!)}
      >
        {stage === 'CONFIGURING' ? (
          <div className="space-y-4">
            <div className="rounded-2xl border border-amber-400/20 bg-amber-400/[0.06] p-4">
              <div className="flex items-start gap-3">
                <span className="mt-1 h-2.5 w-2.5 rounded-full bg-amber-300 shadow-[0_0_18px_rgba(252,211,77,0.7)]" />
                <div>
                  <p className="text-sm font-medium text-amber-100">Infrastructure check in progress</p>
                  <p className="mt-1 text-xs leading-5 text-amber-100/70">
                    Your vote has not been generated or submitted. Wait until the relayer reports ready, then continue normally.
                  </p>
                  {election?.effectiveStateReason && (
                    <p className="mt-2 rounded-lg bg-amber-900/30 px-2 py-1 text-xs font-mono text-amber-200/80">
                      {election.effectiveStateReason}
                    </p>
                  )}
                </div>
              </div>
            </div>

            <div className="grid gap-2 text-xs text-zinc-400 sm:grid-cols-3">
              {['Relayer', 'Smart contract', 'RPC node'].map((label) => (
                <div key={label} className="rounded-xl border border-white/8 bg-white/[0.03] px-3 py-2">
                  <span className="block text-[10px] uppercase tracking-[0.18em] text-zinc-600">Checking</span>
                  <span className="mt-1 block font-medium text-zinc-200">{label}</span>
                </div>
              ))}
            </div>

            <Button onClick={() => electionQuery.refetch()} variant="secondary" className="w-full">
              Check again now
            </Button>
          </div>
        ) : (
          <Link
            to={APP_ROUTES.voterElection(electionId!)}
            className="inline-flex text-sm text-zinc-300 hover:text-white"
          >
            &larr; Back to election
          </Link>
        )}
      </VoterFlowShell>
    )
  }

  // Not registered
  if (secretExists === false)
  {
    return (
      <VoterFlowShell
        eyebrow="Voting"
        title="Not registered"
        description="This device does not have a registration for this election. You needed to register during the registration period."
        backHref={APP_ROUTES.voterElection(electionId!)}
      >
        <Link
          to={APP_ROUTES.voterElection(electionId!)}
          className="inline-flex text-sm text-zinc-300 hover:text-white"
        >
          &larr; Back to election
        </Link>
      </VoterFlowShell>
    )
  }

  if (!election) {
    const loadingError = getErrorMessage(electionQuery.error, 'The election could not be loaded right now.')

    return (
      <VoterFlowShell
        eyebrow="Voting"
        title="Election status unavailable"
        description="The client could not confirm whether this election is ready for voting. Nothing has been submitted from this device."
        backHref={electionId ? APP_ROUTES.voterElection(electionId) : undefined}
      >
        <div className="space-y-4">
          <div className="rounded-2xl border border-red-400/20 bg-red-400/[0.06] p-4">
            <p className="text-sm font-medium text-red-100">Connection check failed</p>
            <p className="mt-2 text-xs leading-5 text-red-100/70">{loadingError}</p>
          </div>
          <Button onClick={() => electionQuery.refetch()} className="w-full">
            Retry status check
          </Button>
        </div>
      </VoterFlowShell>
    )
  }

  // Already voted
  if (step === 'already-voted')
  {
    return (
      <VoterFlowShell
        eyebrow="Step 3 of 3"
        title="You have already voted"
        description="Your vote for this election was already submitted from this device."
        backHref={APP_ROUTES.voterElection(electionId!)}
      >
        <div className="space-y-4">
          <div className="flex flex-col items-center gap-3 py-2">
            <div className="flex h-12 w-12 items-center justify-center rounded-full border border-emerald-700 bg-emerald-900/30">
              <span className="text-lg text-emerald-300">{'\u2713'}</span>
            </div>
            <p className="text-sm text-zinc-400 text-center">
              Each voter can only submit one vote. Your encrypted ballot has been recorded.
            </p>
          </div>
          <Link
            to={APP_ROUTES.voterVerify(electionId!)}
            className="block w-full rounded-xl border border-white/12 bg-white/4 py-2.5 text-center text-sm font-medium text-white transition-colors hover:bg-white/8"
          >
            View my receipt
          </Link>
          <Link
            to={APP_ROUTES.voterElection(electionId!)}
            className="block text-center text-sm text-zinc-500 hover:text-zinc-300"
          >
            Back to election
          </Link>
        </div>
      </VoterFlowShell>
    )
  }

  // Handle vote submission
  async function handleVote()
  {
    if (selectedOption === null || !electionId || !election) return

    // Re-check the readiness gate at click time: the user may have
    // been on the confirmation screen for a while and the backend may
    // have flipped the effective state (e.g. the relayer lost the
    // contract) since the last refetch.
    if (election.effectiveState !== 'VOTING')
    {
      setError('The voting system is not ready. The page will update automatically when it is.')
      return
    }

    if (pin.length < VALIDATION.PIN_MIN_LENGTH)
    {
      setError(`PIN must be at least ${VALIDATION.PIN_MIN_LENGTH} characters.`)
      return
    }

    setStep('preparing')
    setError(null)
    setPreparedBallot(null)

    const onProgress = (progress: { step: string; title: string; detail: string }) => {
      setStep(progress.step as VoteStep)
      setProgressTitle(progress.title)
      setProgressDetail(progress.detail)
    }

    try
    {
      const prepareResult = await prepareBallot({
        portalElectionId: electionId,
        selectedOption,
        pin,
        onProgress,
      })
      if (!prepareResult.ok) {
        throw prepareResult.error
      }

      const prepared = prepareResult.value
      const submitResult = await submitBallot(prepared, onProgress)
      if (!submitResult.ok) {
        setPreparedBallot(prepared)
        throw submitResult.error
      }

      setStep('success')
    }
    catch (err)
    {
      const msg = err instanceof Error ? err.message : 'Voting failed'
      if (msg.includes('Incorrect PIN') || msg.includes('corrupted'))
      {
        setError('Incorrect PIN. Please check your PIN and try again.')
      }
      else
      {
        setError(msg)
      }
      setStep('error')
    }
  }

  async function handleRetrySubmit()
  {
    if (!preparedBallot) return

    setStep('submitting')
    setError(null)

    try
    {
      const submitResult = await submitBallot(preparedBallot, (progress) => {
        setStep(progress.step as VoteStep)
        setProgressTitle(progress.title)
        setProgressDetail(progress.detail)
      })
      if (!submitResult.ok) {
        throw submitResult.error
      }

      setPreparedBallot(null)
      setStep('success')
    }
    catch (err)
    {
      const msg = err instanceof Error ? err.message : 'Vote submission failed'
      setError(msg)
      setStep('error')
    }
  }

  const isWorking = step === 'preparing' || step === 'proving' || step === 'verifying' || step === 'submitting'

  return (
    <VoterFlowShell
      eyebrow="Step 3 of 3"
      title={
        step === 'success'
          ? 'Vote submitted'
          : isWorking
            ? 'Processing your vote'
            : 'Cast your vote'
      }
      description={
        step === 'success'
          ? `Your encrypted vote for "${election.title}" has been recorded.`
          : isWorking
            ? 'Your ballot is being encrypted and a cryptographic proof is being generated. Please do not close this page.'
            : election.title
      }
      backHref={isWorking || step === 'success' ? undefined : APP_ROUTES.voterElection(electionId!)}
    >
      <div className="space-y-5">
        {/* Step: Select option */}
        {(step === 'select' || step === 'confirm') && (
          <div className="space-y-4">
            <div>
              <label className="text-[10px] font-semibold uppercase tracking-[0.2em] text-zinc-500 block mb-3">
                Choose your option
              </label>
              <div className="space-y-2">
                {election.options.map((option, index) => (
                  <button
                    key={index}
                    onClick={() =>
                    {
                      setSelectedOption(index)
                      setStep('confirm')
                      setError(null)
                    }}
                    className={`w-full text-left px-4 py-3 rounded-xl border transition-all text-sm ${
                      selectedOption === index
                        ? 'border-white text-white bg-white/8 ring-1 ring-white/20'
                        : 'border-white/8 text-zinc-400 hover:border-white/20 hover:text-zinc-200'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <span className={`flex h-5 w-5 items-center justify-center rounded-full border text-[10px] ${
                        selectedOption === index
                          ? 'border-white bg-white text-black font-bold'
                          : 'border-zinc-600 text-zinc-600'
                      }`}>
                        {selectedOption === index ? '\u2713' : index + 1}
                      </span>
                      <span>{option}</span>
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* PIN entry — only show after selecting an option */}
            {step === 'confirm' && selectedOption !== null && (
              <div className="space-y-4 border-t border-white/8 pt-4">
                <div className="rounded-xl border border-white/8 bg-[#0b0b0c] p-3">
                  <p className="text-xs text-zinc-500">
                    You selected: <span className="font-medium text-white">{election.options[selectedOption]}</span>
                  </p>
                </div>

                <div>
                  <label className="text-[10px] font-semibold uppercase tracking-[0.2em] text-zinc-500 block mb-2">
                    Enter your PIN to confirm
                  </label>
                  <div className="relative">
                    <input
                      type={showPin ? 'text' : 'password'}
                      value={pin}
                      onChange={(e) =>
                      {
                        setPin(e.target.value)
                        setError(null)
                      }}
                      placeholder="Your registration PIN"
                      className="w-full bg-[#0a0a0a] border border-white/10 rounded-xl px-3 py-2.5 text-white text-sm placeholder:text-zinc-600 focus:outline-none focus:border-white/30 transition-colors"
                      autoComplete="off"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPin((v) => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300 text-xs transition-colors"
                    >
                      {showPin ? 'Hide' : 'Show'}
                    </button>
                  </div>
                </div>

                <Alert variant="warning">
                  <p className="text-xs">
                    <strong>This action is final.</strong> Once submitted, your vote cannot be changed or revoked.
                  </p>
                </Alert>

                {error && <Alert>{error}</Alert>}

                <Button
                  onClick={handleVote}
                  disabled={pin.length < VALIDATION.PIN_MIN_LENGTH}
                  className="w-full"
                >
                  Submit my vote
                </Button>
              </div>
            )}
          </div>
        )}

        {/* Step: Processing pipeline */}
        {isWorking && (
          <div className="space-y-5">
            <div className="flex flex-col items-center gap-3 py-2">
              <div className="w-10 h-10 border-2 border-zinc-700 border-t-white rounded-full animate-spin" />
              <div className="text-center">
                <p className="text-sm font-medium text-zinc-200">{progressTitle}</p>
                <p className="mt-1 text-xs text-zinc-500 leading-5">{progressDetail}</p>
              </div>
            </div>

            <div className="rounded-xl border border-white/8 bg-[#0b0b0c] p-4">
              <p className="mb-3 text-[10px] font-semibold uppercase tracking-[0.2em] text-zinc-500">Processing pipeline</p>
              <div className="space-y-3">
                {PIPELINE_STEPS.map(({ step: pipelineStep, label, detail }, index) => {
                  const currentIndex = PIPELINE_STEPS.findIndex((entry) => entry.step === step)
                  const isActive = step === pipelineStep
                  const isComplete = currentIndex > index

                  return (
                    <div key={pipelineStep} className="flex items-start gap-3">
                      <span
                        className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[10px] font-bold transition-all ${
                          isComplete
                            ? 'border-emerald-600 bg-emerald-900/40 text-emerald-300'
                            : isActive
                              ? 'border-white bg-white text-black animate-pulse'
                              : 'border-zinc-700 text-zinc-600'
                        }`}
                      >
                        {isComplete ? '\u2713' : index + 1}
                      </span>
                      <div>
                        <span className={`text-sm ${isActive || isComplete ? 'text-zinc-200' : 'text-zinc-600'}`}>
                          {label}
                        </span>
                        {isActive && (
                          <p className="mt-0.5 text-xs text-zinc-500">{detail}</p>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        )}

        {/* Step: Success */}
        {step === 'success' && (
          <div className="space-y-5">
            <div className="flex flex-col items-center gap-3 py-2">
              <div className="flex h-14 w-14 items-center justify-center rounded-full border border-emerald-700 bg-emerald-900/30">
                <span className="text-2xl text-emerald-300">{'\u2713'}</span>
              </div>
              <div className="text-center">
                <p className="font-medium text-white">Vote submitted successfully</p>
                <p className="mt-1 text-sm text-zinc-400">
                  Your encrypted ballot was accepted by the relayer and will be anchored on-chain shortly. Nobody can see how you voted.
                </p>
              </div>
            </div>

            <Link
              to={APP_ROUTES.voterVerify(electionId!)}
              className="block w-full rounded-xl bg-white py-2.5 text-center text-sm font-medium text-black transition-colors hover:bg-zinc-100"
            >
              View my receipt
            </Link>

            <Link
              to={APP_ROUTES.voterElection(electionId!)}
              className="block text-center text-sm text-zinc-500 hover:text-zinc-300 transition-colors"
            >
              Back to election
            </Link>
          </div>
        )}

        {/* Step: Error */}
        {step === 'error' && (
          <div className="space-y-4">
            {isRelayerConnectivityError(error) ? (
              <div className="overflow-hidden rounded-2xl border border-red-400/20 bg-gradient-to-br from-red-500/[0.10] via-white/[0.04] to-white/[0.02]">
                <div className="border-b border-white/8 p-4">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-red-200/70">Relayer offline</p>
                      <h2 className="mt-2 text-lg font-semibold text-white">Your vote was not submitted</h2>
                    </div>
                    <span className="rounded-full border border-red-300/25 bg-red-300/10 px-2.5 py-1 text-[10px] font-medium uppercase tracking-[0.16em] text-red-100">
                      Unreachable
                    </span>
                  </div>
                  <p className="mt-3 text-sm leading-6 text-zinc-300">
                    The browser generated the encrypted ballot, but it could not reach the relayer to publish it. No receipt was created and no vote has been recorded.
                  </p>
                </div>

                <div className="space-y-3 p-4">
                  <div className="rounded-xl border border-white/8 bg-black/25 p-3">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-zinc-500">Technical detail</p>
                    <p className="mt-1 text-xs leading-5 text-zinc-300">{error}</p>
                  </div>

                  <div className="grid gap-2 sm:grid-cols-3">
                    {[
                      ['Ballot', 'Not recorded'],
                      ['Receipt', 'Not issued'],
                      ['Next step', 'Retry safely'],
                    ].map(([label, value]) => (
                      <div key={label} className="rounded-xl border border-white/8 bg-white/[0.03] px-3 py-2">
                        <span className="block text-[10px] uppercase tracking-[0.18em] text-zinc-600">{label}</span>
                        <span className="mt-1 block text-xs font-medium text-zinc-200">{value}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              error && <Alert>{error}</Alert>
            )}

            {isStaleCredentialsError(error) && (
              <Link
                to={APP_ROUTES.voterMerklePath(electionId!)}
                className="block w-full rounded-xl bg-white py-2.5 text-center text-sm font-medium text-black transition-colors hover:bg-zinc-100"
              >
                Refresh voting credentials
              </Link>
            )}

            {preparedBallot ? (
              <Button
                onClick={handleRetrySubmit}
                className="w-full"
              >
                Retry submission
              </Button>
            ) : null}

            <Button
              onClick={() =>
              {
                setStep('confirm')
                setError(null)
                setPin('')
                setPreparedBallot(null)
              }}
              variant="secondary"
              className="w-full"
            >
              {preparedBallot ? 'Start over' : 'Try again'}
            </Button>

            <Link
              to={APP_ROUTES.voterElection(electionId!)}
              className="block text-center text-sm text-zinc-500 hover:text-zinc-300 transition-colors"
            >
              Back to election
            </Link>
          </div>
        )}
      </div>
    </VoterFlowShell>
  )
}

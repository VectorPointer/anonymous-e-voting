import { Link } from 'react-router-dom'
import { Alert } from '../../../components'
import { isVoterRegistrationOpen } from '../../../lib/electionLifecycle'
import { APP_ROUTES } from '../../../lib/routes'
import type { Election } from '../../../types'

interface ElectionGateStateViewProps
{
  election: Election
  electionId: string
  secretExists: boolean
  merklePathReady: boolean
  hasReceipt: boolean
}

// ── Workflow stepper ────────────────────────────────────
// Shows the voter where they are in the process

interface WorkflowStep {
  label: string
  done: boolean
  active: boolean
}

function VoterWorkflowStepper({ steps }: { steps: WorkflowStep[] })
{
  return (
    <div className="rounded-xl border border-white/8 bg-[#0b0b0c] p-4">
      <p className="mb-3 text-[10px] font-semibold uppercase tracking-[0.2em] text-zinc-500">Your progress</p>
      <div className="space-y-2.5">
        {steps.map((step, index) => (
          <div key={step.label} className="flex items-center gap-3">
            <span
              className={`inline-flex h-6 w-6 items-center justify-center rounded-full border text-[10px] font-bold transition-all ${
                step.done
                  ? 'border-emerald-600 bg-emerald-900/40 text-emerald-300'
                  : step.active
                    ? 'border-white bg-white text-black'
                    : 'border-zinc-700 text-zinc-600'
              }`}
            >
              {step.done ? '\u2713' : index + 1}
            </span>
            <span className={`text-sm ${
              step.done
                ? 'text-emerald-300/80'
                : step.active
                  ? 'font-medium text-white'
                  : 'text-zinc-600'
            }`}>
              {step.label}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

function buildVoterSteps(
  election: Election,
  secretExists: boolean,
  merklePathReady: boolean,
  hasReceipt: boolean,
): WorkflowStep[]
{
  const registrationOpen = isVoterRegistrationOpen(election)
  const isVotingOrLater = election.state === 'VOTING' || election.state === 'TALLYING' || election.state === 'CLOSED'
  const isTallyOrClosed = election.state === 'TALLYING' || election.state === 'CLOSED'

  return [
    {
      label: 'Register your identity',
      done: secretExists,
      active: !secretExists && (election.state === 'REGISTRATION' && registrationOpen),
    },
    {
      label: 'Prepare your voting credentials',
      done: merklePathReady,
      active: secretExists && !merklePathReady && (election.state === 'REGISTRATION' && !registrationOpen || isVotingOrLater),
    },
    {
      label: 'Cast your encrypted vote',
      done: hasReceipt,
      active: secretExists && merklePathReady && !hasReceipt && election.state === 'VOTING',
    },
    {
      label: 'Verify your receipt',
      done: false,
      active: hasReceipt && isTallyOrClosed,
    },
  ]
}

// ── Main component ──────────────────────────────────────

export function ElectionGateStateView(
  {
    election,
    electionId,
    secretExists,
    merklePathReady,
    hasReceipt,
  }: ElectionGateStateViewProps,
)
{
  const registrationOpen = isVoterRegistrationOpen(election)
  const steps = buildVoterSteps(election, secretExists, merklePathReady, hasReceipt)
  const showStepper = election.state !== 'SETUP' && (secretExists || registrationOpen)

  switch (election.state)
  {
    case 'SETUP':
      return (
        <div className="space-y-3">
          <Alert variant="info">
            This election is being prepared. Registration has not started yet.
          </Alert>
          <p className="text-zinc-400 text-sm">
            You will be able to register using this same link once the organizer opens the registration period.
          </p>
        </div>
      )

    case 'REGISTRATION':
      return (
        <div className="space-y-4">
          {showStepper && <VoterWorkflowStepper steps={steps} />}

          {secretExists ? (
            <div className="space-y-3">
              <Alert variant="success">
                {registrationOpen
                  ? 'You are registered. Your identity is securely stored on this device.'
                  : 'Your identity is locked in the frozen census.'}
              </Alert>
              {registrationOpen ? (
                <p className="text-zinc-400 text-sm">
                  Your credentials are safe. Once the organizer freezes the census and opens voting, you will be able to cast your vote.
                </p>
              ) : (
                <>
                  <Link
                    to={merklePathReady ? APP_ROUTES.voterElection(electionId) : APP_ROUTES.voterMerklePath(electionId)}
                    className="block w-full rounded-xl bg-white py-2.5 text-center text-sm font-medium text-black transition-colors hover:bg-zinc-100"
                  >
                    {merklePathReady ? 'Ready to vote — waiting for voting to open' : 'Prepare your voting credentials'}
                  </Link>
                </>
              )}
            </div>
          ) : registrationOpen ? (
            <div className="space-y-3">
              <p className="text-zinc-400 text-sm">
                Registration is open. Use the credentials provided by the organizer to register your identity securely on this device.
              </p>
              <Link
                to={APP_ROUTES.voterRegister(electionId)}
                className="block w-full rounded-xl bg-white py-2.5 text-center text-sm font-medium text-black transition-colors hover:bg-zinc-100"
              >
                Register to vote
              </Link>
            </div>
          ) : (
            <div className="space-y-3">
              <Alert variant="warning">
                The registration period has ended.
              </Alert>
              <p className="text-zinc-400 text-sm">
                New registrations are no longer accepted. If you registered from another device, you will need to use that device to vote.
              </p>
            </div>
          )}
        </div>
      )

    case 'VOTING':
      return (
        <div className="space-y-4">
          {showStepper && <VoterWorkflowStepper steps={steps} />}

          {secretExists ? (
            hasReceipt ? (
              <div className="space-y-3">
                <Alert variant="success">
                  Your vote has been submitted successfully.
                </Alert>
                <Link
                  to={APP_ROUTES.voterVerify(electionId)}
                  className="block w-full rounded-xl border border-white/12 bg-white/4 py-2.5 text-center text-sm font-medium text-white transition-colors hover:bg-white/8"
                >
                  View my receipt
                </Link>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="rounded-xl border border-white/8 bg-[#0b0b0c] p-4">
                  <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.2em] text-zinc-500">Ballot options</p>
                  <div className="space-y-2">
                    {election.options.map((option, index) => (
                      <div key={option} className="flex items-start gap-2 text-sm text-zinc-300">
                        <span className="w-5 shrink-0 text-right font-mono text-xs text-zinc-600">{index + 1}.</span>
                        <span>{option}</span>
                      </div>
                    ))}
                  </div>
                </div>
                <Link
                  to={merklePathReady ? APP_ROUTES.voterVote(electionId) : APP_ROUTES.voterMerklePath(electionId)}
                  className="block w-full rounded-xl bg-white py-2.5 text-center text-sm font-medium text-black transition-colors hover:bg-zinc-100"
                >
                  {merklePathReady ? 'Cast your vote' : 'Prepare your voting credentials'}
                </Link>
              </div>
            )
          ) : (
            <div className="space-y-3">
              <Alert>
                You are not registered on this device.
              </Alert>
              <p className="text-zinc-400 text-sm">
                The registration period has ended. If you registered from another device, please use that device to vote.
              </p>
            </div>
          )}
        </div>
      )

    case 'TALLYING':
      return (
        <div className="space-y-4">
          {showStepper && <VoterWorkflowStepper steps={steps} />}

          <Alert variant="info">Voting has ended. Results are being calculated.</Alert>
          {hasReceipt ? (
            <Link
              to={APP_ROUTES.voterVerify(electionId)}
              className="block w-full rounded-xl border border-white/12 bg-white/4 py-2.5 text-center text-sm font-medium text-white transition-colors hover:bg-white/8"
            >
              View my receipt
            </Link>
          ) : secretExists ? (
            <p className="text-zinc-400 text-sm">
              No vote receipt was found on this device. If you voted from another device, your vote is still recorded.
            </p>
          ) : (
            <p className="text-zinc-400 text-sm">
              This device was not used to vote in this election.
            </p>
          )}
        </div>
      )

    case 'CLOSED':
      return (
        <div className="space-y-4">
          {showStepper && <VoterWorkflowStepper steps={steps} />}

          {election.results ? (
            <div className="space-y-3">
              <Alert variant="success">The election is complete. Final results are available.</Alert>
              <div className="rounded-xl border border-white/8 bg-[#0b0b0c] p-4">
                <p className="mb-3 text-[10px] font-semibold uppercase tracking-[0.2em] text-zinc-500">Results</p>
                <div className="space-y-2.5">
                  {election.options.map((option) => {
                    const count = (election.results as Record<string, number>)?.[option] ?? 0
                    const total = Object.values(election.results as Record<string, number>).reduce((s, c) => s + c, 0)
                    const pct = total > 0 ? Math.round((count / total) * 100) : 0
                    return (
                      <div key={option}>
                        <div className="mb-1 flex items-baseline justify-between text-sm">
                          <span className="text-zinc-300">{option}</span>
                          <span className="font-mono text-xs text-zinc-500">{count} ({pct}%)</span>
                        </div>
                        <div className="h-1.5 overflow-hidden rounded-full bg-zinc-800">
                          <div
                            className="h-full rounded-full bg-white/60 transition-all"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    )
                  })}
                </div>
                <p className="mt-3 text-xs text-zinc-600">
                  Total votes: {election.votesCount}
                </p>
              </div>
            </div>
          ) : (
            <Alert variant="info">This election is closed. Results have not been published yet.</Alert>
          )}

          {hasReceipt && (
            <Link
              to={APP_ROUTES.voterVerify(electionId)}
              className="block w-full rounded-xl border border-white/12 bg-white/4 py-2.5 text-center text-sm font-medium text-white transition-colors hover:bg-white/8"
            >
              View my receipt
            </Link>
          )}
        </div>
      )
  }
}

import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Alert, Button, Input, PasswordField } from '../../components'
import { useElection } from '../../hooks'
import { isVoterRegistrationOpen } from '../../lib/electionLifecycle'
import { hasIdentity, hasMerklePath } from '../../lib/storage'
import { formatEuropeanDateTime } from '../../lib/dates'
import { APP_ROUTES } from '../../lib/routes'
import { VALIDATION } from '../../types'
import type { Election } from '../../types'
import { registerVoter } from '../../use-cases/voter-register'
import { VoterFlowShell } from './components'

const MIN_CA_CODE_LENGTH = 6

type RegisterStatus = 'checking' | 'idle' | 'registering' | 'success' | 'error'

function formatRegistrationErrorMessage(message: string): string
{
  if (message.includes('already registered a commitment'))
  {
    return 'This user has already completed registration for this election. Each user can only register once.'
  }

  if (message.includes('Invalid user or code'))
  {
    return 'The user or code you entered is not valid. Please check your credentials and try again.'
  }

  return message
}

export function VoterRegisterPage()
{
  // === BASE CASE
  const { electionId } = useParams<{ electionId: string }>()
  const electionQuery = useElection(electionId, !!electionId)
  const election: Election | null = electionQuery.data ?? null

  const [user, setUser] = useState('')
  const [code, setCode] = useState('')
  const [pin, setPin] = useState('')
  const [pinConfirm, setPinConfirm] = useState('')
  const [status, setStatus] = useState<RegisterStatus>('checking')
  const [error, setError] = useState<string | null>(null)
  const [commitment, setCommitment] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [merklePathReady, setMerklePathReady] = useState(false)

  // 1.1. Check whether this browser already stores a protected identity.
  useEffect(() =>
  {
    if (!electionId) return

    Promise.all([hasIdentity(electionId), hasMerklePath(electionId)]).then(([exists, hasStoredMerklePath]) =>
    {
      setMerklePathReady(hasStoredMerklePath)
      setStatus(exists ? 'success' : 'idle')
    })
  }, [electionId])

  // === GENERAL CASE

  // 2.1. Registration handler
  async function handleRegister()
  {
    if (!electionId) return

    if (!user.trim())
    {
      setError('Please enter your user identifier.')
      return
    }

    if (code.length < MIN_CA_CODE_LENGTH)
    {
      setError(`The code must be at least ${MIN_CA_CODE_LENGTH} characters long.`)
      return
    }

    if (pin.length < VALIDATION.PIN_MIN_LENGTH)
    {
      setError(`The PIN must be at least ${VALIDATION.PIN_MIN_LENGTH} characters long.`)
      return
    }

    if (pin !== pinConfirm)
    {
      setError('The PINs you entered do not match. Please try again.')
      return
    }

    setStatus('registering')
    setError(null)

    try
    {
      const registerResult = await registerVoter({
        portalElectionId: electionId,
        user,
        code,
        pin,
      })
      if (!registerResult.ok) {
        throw registerResult.error
      }

      setCommitment(registerResult.value.commitment)
      setMerklePathReady(false)
      setStatus('success')
    }
    catch (err)
    {
      setError(err instanceof Error ? formatRegistrationErrorMessage(err.message) : 'Registration failed. Please try again.')
      setStatus('error')
    }
  }

  function copyCommitment()
  {
    if (!commitment)
    {
      return
    }

    void navigator.clipboard.writeText(commitment)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const backHref = electionId ? `/e/${electionId}` : '/'
  const pinValid = pin.length >= VALIDATION.PIN_MIN_LENGTH && pin === pinConfirm
  const credentialsValid = user.trim().length > 0 && code.length >= MIN_CA_CODE_LENGTH
  const canSubmit = Boolean(electionId) && (status === 'idle' || status === 'error') && pinValid && credentialsValid
  const alreadyRegisteredOnDevice = status === 'success' && !commitment
  const hasRegisteredSecret = status === 'success'

  if (electionQuery.isLoading || status === 'checking')
  {
    return (
      <VoterFlowShell
        eyebrow="Step 1 of 3"
        title="Preparing registration"
        description="Checking if this device is already registered for this election."
        backHref={backHref}
      >
        <div className="flex items-center justify-center py-8">
          <div className="w-6 h-6 border-2 border-zinc-700 border-t-zinc-300 rounded-full animate-spin" />
        </div>
      </VoterFlowShell>
    )
  }

  if (!election)
  {
    return (
      <VoterFlowShell
        eyebrow="Registration"
        title="Election not found"
        description="This election does not exist or the link may be incorrect."
        backHref="/"
      >
        <Link
          to="/"
          className="inline-flex text-sm text-zinc-300 transition-colors hover:text-white"
        >
          Go to home page
        </Link>
      </VoterFlowShell>
    )
  }

  const registrationOpen = isVoterRegistrationOpen(election)

  if (!registrationOpen)
  {
    const secureVotingHref = electionId
      ? election.state === 'REGISTRATION' && election.merkleRoot
        ? APP_ROUTES.voterMerklePath(electionId)
        : APP_ROUTES.voterElection(electionId)
      : '/'

    return (
      <VoterFlowShell
        eyebrow="Registration"
        title={
          election.state === 'SETUP'
            ? 'Registration has not started'
            : election.state === 'REGISTRATION'
              ? 'Registration period ended'
            : election.state === 'VOTING'
              ? 'Registration is closed'
              : election.state === 'TALLYING'
                ? 'Voting is being tallied'
                : 'Election is complete'
        }
        description={
          election.state === 'SETUP'
            ? 'The organizer is still preparing this election. You will be able to register once the registration period opens.'
            : election.state === 'REGISTRATION'
              ? 'The census has been frozen and no new registrations are accepted.'
            : election.state === 'VOTING'
              ? 'The registration window has closed. If you registered from this device earlier, you can proceed to vote.'
              : election.state === 'TALLYING'
                ? 'Voting has ended and results are being calculated.'
                : 'This election is complete.'
        }
        backHref={backHref}
      >
        <div className="space-y-4">
          {election.state === 'SETUP' && (
            <div className="rounded-2xl border border-white/8 bg-[#0b0b0c] p-4">
              <p className="text-xs uppercase tracking-wide text-zinc-500">Scheduled opening</p>
              <p className="mt-2 font-medium text-white">{formatEuropeanDateTime(election.openTime)}</p>
            </div>
          )}

          {hasRegisteredSecret && (election.state === 'REGISTRATION' || election.state === 'VOTING') && (
            <>
              <Alert variant="success">
                Your identity is already registered on this device.
              </Alert>
              <Link
                to={secureVotingHref}
                className="block w-full rounded-xl bg-white py-2.5 text-center text-sm font-medium text-black transition-colors hover:bg-zinc-100"
              >
                {election.state === 'VOTING'
                  ? merklePathReady ? 'Go to voting' : 'Prepare voting credentials'
                  : merklePathReady ? 'Review your credentials' : 'Prepare voting credentials'}
              </Link>
            </>
          )}

          {!hasRegisteredSecret && (election.state === 'REGISTRATION' || election.state === 'VOTING') && (
            <Alert variant="warning">
              This device does not have a registration for this election.
            </Alert>
          )}

          <Link
            to={backHref}
            className="inline-flex text-sm text-zinc-300 transition-colors hover:text-white"
          >
            &larr; Back to election
          </Link>
        </div>
      </VoterFlowShell>
    )
  }

  return (
    <VoterFlowShell
      eyebrow="Step 1 of 3"
      title="Register your identity"
      description={`Enter the credentials provided by the organizer for "${election.title}". Your identity will be generated and stored securely on this device.`}
      backHref={backHref}
    >
      <div className="space-y-5">
        {status !== 'success' && (
          <Alert variant="warning">
            <p className="font-medium">Remember your PIN</p>
            <p className="mt-1 text-xs opacity-80">
              Your PIN protects your identity on this device. If you lose it, you will not be able to vote. There is no recovery option.
            </p>
          </Alert>
        )}

        {status !== 'success' ? (
          <>
            <section className="space-y-4">
              <div className="space-y-1">
                <h2 className="text-sm font-medium text-white">Election credentials</h2>
                <p className="text-xs text-zinc-500">
                  Provided by the organizer via email or other secure channel.
                </p>
              </div>

              <Input
                id="voter-user"
                label="User"
                value={user}
                onChange={(event) =>
                {
                  setUser(event.target.value)
                  setError(null)
                }}
                placeholder="e.g. your email address"
                autoComplete="username"
                disabled={status === 'registering'}
              />

              <PasswordField
                id="voter-code"
                label="Secret code"
                value={code}
                onChange={(event) =>
                {
                  setCode(event.target.value)
                  setError(null)
                }}
                placeholder={`At least ${MIN_CA_CODE_LENGTH} characters`}
                autoComplete="current-password"
                disabled={status === 'registering'}
              />
            </section>

            <div className="h-px bg-white/8" />

            <section className="space-y-4">
              <div className="space-y-1">
                <h2 className="text-sm font-medium text-white">Choose a local PIN</h2>
                <p className="text-xs text-zinc-500">
                  This PIN never leaves your device. It encrypts your identity locally.
                </p>
              </div>

              <PasswordField
                id="voter-pin"
                label="PIN"
                value={pin}
                onChange={(event) =>
                {
                  setPin(event.target.value)
                  setError(null)
                }}
                placeholder={`At least ${VALIDATION.PIN_MIN_LENGTH} characters`}
                autoComplete="new-password"
                disabled={status === 'registering'}
              />

              <PasswordField
                id="voter-pin-confirm"
                label="Confirm PIN"
                value={pinConfirm}
                onChange={(event) =>
                {
                  setPinConfirm(event.target.value)
                  setError(null)
                }}
                placeholder="Re-enter your PIN"
                autoComplete="new-password"
                disabled={status === 'registering'}
              />
            </section>

            {error && <Alert>{error}</Alert>}

            <Button
              onClick={handleRegister}
              disabled={!canSubmit}
              isLoading={status === 'registering'}
              loadingText="Validating credentials and registering..."
              className="w-full"
            >
              Register
            </Button>
          </>
        ) : (
          <div className="space-y-5">
            <div className="flex flex-col items-center gap-3 py-2">
              <div className="flex h-12 w-12 items-center justify-center rounded-full border border-emerald-700 bg-emerald-900/30">
                <span className="text-lg text-emerald-300">{'\u2713'}</span>
              </div>
              <div className="text-center">
                <p className="font-medium text-white">
                  {alreadyRegisteredOnDevice ? 'Already registered' : 'Registration complete'}
                </p>
                <p className="mt-1 text-sm text-zinc-400">
                  {alreadyRegisteredOnDevice
                    ? 'This device already has a registered identity for this election.'
                    : 'Your identity has been generated and stored securely on this device.'}
                </p>
              </div>
            </div>

            {commitment && (
              <div className="space-y-1.5">
                <label className="block text-xs uppercase tracking-wide text-zinc-500">
                  Your commitment (public identifier)
                </label>
                <div className="flex items-center gap-2">
                  <code className="flex-1 truncate rounded-xl border border-white/10 bg-[#0b0b0c] px-3 py-2 text-xs text-zinc-400">
                    {commitment}
                  </code>
                  <button
                    type="button"
                    onClick={copyCommitment}
                    className="shrink-0 rounded-lg border border-white/10 px-3 py-2 text-xs text-zinc-400 transition-colors hover:border-white/20 hover:text-white"
                  >
                    {copied ? 'Copied!' : 'Copy'}
                  </button>
                </div>
                <p className="text-xs text-zinc-600">
                  This commitment is your anonymous entry in the census. Save it for your records.
                </p>
              </div>
            )}

            <Alert variant="info">
              <p className="text-xs">
                <strong>Next step:</strong> Wait for the organizer to freeze the census, then prepare your voting credentials. You can follow this from the election page.
              </p>
            </Alert>

            <Link
              to={backHref}
              className="block w-full rounded-xl border border-white/12 bg-white/4 py-2.5 text-center text-sm font-medium text-white transition-colors hover:bg-white/8"
            >
              Back to election
            </Link>
          </div>
        )}
      </div>
    </VoterFlowShell>
  )
}

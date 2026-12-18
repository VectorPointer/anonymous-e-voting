import { useState, useEffect } from 'react'
import { useParams, Link } from 'react-router-dom'
import { hasIdentity, hasMerklePath, loadMerklePath } from '../../lib/storage'
import { useElection } from '../../hooks'
import { Button, Alert } from '../../components'
import { APP_ROUTES } from '../../lib/routes'
import type { Election, MerklePathBundle } from '../../types'
import { fetchMerklePath } from '../../use-cases/fetch-merkle-path'
import { VoterFlowShell } from './components'

// ─────────────────────────────────��────────────────────────
// MerklePathPage — derive and cache the Merkle path locally
// ──────────────────────────────────────────────────────────

type PathStep = 'checking' | 'ready' | 'fetching' | 'cached' | 'error'

export function MerklePathPage()
{
  const { electionId } = useParams<{ electionId: string }>()

  const [step, setStep] = useState<PathStep>('checking')
  const [error, setError] = useState<string | null>(null)
  const [secretExists, setSecretExists] = useState<boolean | null>(null)
  const [cachedPath, setCachedPath] = useState<MerklePathBundle | null>(null)

  const electionQuery = useElection(electionId, !!electionId)
  const election: Election | null = electionQuery.data ?? null
  const isLoading = electionQuery.isLoading

  // Check for local identity and cached path
  useEffect(() =>
  {
    if (!electionId) return

    async function check()
    {
      const exists = await hasIdentity(electionId!)
      setSecretExists(exists)

      if (!exists)
      {
        setStep('error')
        setError('No registration found on this device for this election.')
        return
      }

      const pathCached = await hasMerklePath(electionId!)
      if (pathCached)
      {
        const pathResult = await loadMerklePath(electionId!)
        if (pathResult.ok)
        {
          setCachedPath(pathResult.value)
          setStep('cached')
          return
        }
      }

      setStep('ready')
    }

    check()
  }, [electionId])

  useEffect(() =>
  {
    if (step === 'ready' && electionId)
    {
      void handleFetchPath()
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step])

  async function handleFetchPath()
  {
    if (!electionId) return

    setStep('fetching')
    setError(null)

    try
    {
      const pathResult = await fetchMerklePath(electionId)
      if (!pathResult.ok) {
        throw pathResult.error
      }

      setCachedPath(pathResult.value)
      setStep('cached')
    }
    catch (err)
    {
      setError(err instanceof Error ? err.message : 'Failed to prepare voting credentials. Please try again.')
      setStep('error')
    }
  }

  const backHref = electionId ? APP_ROUTES.voterElection(electionId) : '/'

  if (isLoading || step === 'checking')
  {
    return (
      <VoterFlowShell
        eyebrow="Step 2 of 3"
        title="Preparing credentials"
        description="Checking your registration and the census status."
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
        eyebrow="Credentials"
        title="Election not found"
        description="This election does not exist or the link may be incorrect."
        backHref="/"
      >
        <Link to="/" className="inline-flex text-sm text-zinc-300 hover:text-white">
          Go to home page
        </Link>
      </VoterFlowShell>
    )
  }

  if (step === 'error' && !secretExists)
  {
    return (
      <VoterFlowShell
        eyebrow="Credentials"
        title="Not registered"
        description="This device does not have a registration for this election. You must register first before preparing your voting credentials."
        backHref={backHref}
      >
        <Link
          to={backHref}
          className="inline-flex text-sm text-zinc-300 hover:text-white"
        >
          &larr; Back to election
        </Link>
      </VoterFlowShell>
    )
  }

  return (
    <VoterFlowShell
      eyebrow="Step 2 of 3"
      title={step === 'cached' ? 'Credentials ready' : 'Prepare voting credentials'}
      description={
        step === 'cached'
          ? 'Your voting credentials are stored locally. You are ready to cast your vote.'
          : 'Your credentials prove you belong to the census without revealing your identity. They are computed entirely on this device.'
      }
      backHref={backHref}
    >
      <div className="space-y-4">
{step === 'fetching' && (
          <div className="space-y-4 py-4">
            <div className="flex flex-col items-center gap-3">
              <div className="w-8 h-8 border-2 border-zinc-700 border-t-white rounded-full animate-spin" />
              <p className="text-sm font-medium text-zinc-200">Computing your credentials</p>
              <p className="text-xs text-zinc-500 text-center leading-5">
                Downloading the frozen census, verifying its integrity, and deriving your inclusion proof locally.
              </p>
            </div>

            <div className="rounded-xl border border-white/8 bg-[#0b0b0c] p-4">
              <div className="space-y-2 text-xs text-zinc-500">
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 border border-zinc-600 border-t-zinc-300 rounded-full animate-spin" />
                  <span>Fetching and verifying census snapshot</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="h-3 w-3 rounded-full border border-zinc-700" />
                  <span>Building the Merkle tree</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="h-3 w-3 rounded-full border border-zinc-700" />
                  <span>Deriving your inclusion proof</span>
                </div>
              </div>
            </div>
          </div>
        )}

        {step === 'ready' && (
          <div className="flex items-center justify-center py-4">
            <div className="w-6 h-6 border-2 border-zinc-700 border-t-zinc-300 rounded-full animate-spin" />
          </div>
        )}

        {step === 'cached' && (
          <div className="space-y-4">
            <div className="flex flex-col items-center gap-3 py-2">
              <div className="flex h-12 w-12 items-center justify-center rounded-full border border-emerald-700 bg-emerald-900/30">
                <span className="text-lg text-emerald-300">{'\u2713'}</span>
              </div>
              <p className="text-sm text-zinc-400 text-center">
                Your voting credentials have been verified and stored on this device.
              </p>
            </div>

            {cachedPath && (
              <div className="rounded-xl border border-white/8 bg-[#0b0b0c] p-4 space-y-3">
                <div>
                  <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-zinc-600 block mb-1">
                    Tree depth
                  </span>
                  <span className="text-zinc-300 text-sm font-mono">{cachedPath.depth}</span>
                </div>
                <div>
                  <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-zinc-600 block mb-1">
                    Census root
                  </span>
                  <code className="text-zinc-400 text-xs font-mono break-all leading-5">
                    {cachedPath.merkleRoot}
                  </code>
                </div>
              </div>
            )}

            {election.state === 'VOTING' ? (
              <Link
                to={APP_ROUTES.voterVote(electionId!)}
                className="block w-full rounded-xl bg-white py-2.5 text-center text-sm font-medium text-black transition-colors hover:bg-zinc-100"
              >
                Continue to vote
              </Link>
            ) : (
              <Alert variant="info">
                <p className="text-xs">
                  <strong>Next step:</strong> Once the organizer opens voting, you can cast your encrypted vote from this device.
                </p>
              </Alert>
            )}
          </div>
        )}

        {step === 'error' && secretExists && (
          <div className="space-y-4">
            {error && <Alert>{error}</Alert>}
            <Button
              onClick={() =>
              {
                setStep('ready')
                setError(null)
              }}
              variant="secondary"
              className="w-full"
            >
              Try again
            </Button>
          </div>
        )}

        <Link
          to={backHref}
          className="block text-center text-sm text-zinc-500 hover:text-zinc-300 transition-colors"
        >
          &larr; Back to election
        </Link>
      </div>
    </VoterFlowShell>
  )
}

import { useState, useEffect } from 'react'
import { useParams, Link } from 'react-router-dom'
import { useSessionStore } from '../../store/sessionStore'
import { hasIdentity, hasMerklePath, loadReceipt } from '../../lib/storage'
import { Spinner, StateBadge } from '../../components'
import { useElection } from '../../hooks'
import type { ElectionState, Election } from '../../types'
import { formatEuropeanDateTime } from '../../lib/dates'
import { ElectionGateStateView } from './components'

// ──────────────────────────────────────────────────────────
// ElectionGatePage — voter entry point for an election
//
// Flow:
//   1. Voter arrives at /e/:electionId (no login required)
//   2. Election data loads publicly
//   3. During REGISTRATION, the voter can jump directly to commitment registration
//   4. The same public link adapts to each election state
//   5. If the voter registered on this device, secure local actions appear automatically
// ──────────────────────────────────────────────────────────

export function ElectionGatePage()
{
  // === BASE CASE
  const { electionId } = useParams<{ electionId: string }>()
  const { session } = useSessionStore()
  const [secretExists, setSecretExists] = useState<boolean | null>(null)
  const [merklePathReady, setMerklePathReady] = useState<boolean | null>(null)
  const [hasReceipt, setHasReceipt] = useState<boolean>(false)

  // Election data is public for the voter entry route.
  const electionQuery = useElection(electionId, !!electionId)
  const election: Election | null = electionQuery.data ?? null
  const isLoading = electionQuery.isLoading

  // Check if voter has a protected local identity (already registered)
  useEffect(() =>
  {
    if (!electionId)
    {
      return
    }

    Promise.all([
      hasIdentity(electionId),
      hasMerklePath(electionId),
      loadReceipt(electionId),
    ]).then(([hasStoredIdentity, hasStoredMerklePath, receiptResult]) =>
    {
      setSecretExists(hasStoredIdentity)
      setMerklePathReady(hasStoredMerklePath)
      setHasReceipt(receiptResult.ok)
    })
  }, [electionId])

  // === GENERAL CASE

  // 1. Loading state
  if (isLoading)
  {
    return <Spinner text="Loading election..." />
  }

  // 2. Not found
  if (!election)
  {
    return (
      <div className="min-h-screen bg-black flex items-center justify-center p-4">
        <div className="text-center space-y-3">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-zinc-800 bg-zinc-900">
            <span className="text-lg text-zinc-500">?</span>
          </div>
          <h1 className="text-white text-lg font-medium">Election not found</h1>
          <p className="text-zinc-400 text-sm">
            This election does not exist or the link may be incorrect.
          </p>
          {session && (
            <Link to="/dashboard" className="inline-block text-zinc-400 text-sm hover:text-white transition-colors">
              Back to dashboard
            </Link>
          )}
        </div>
      </div>
    )
  }

  const hasIsegoSession = !!session
  const localAccessReady = secretExists !== null && merklePathReady !== null

  // 4. Show election details
  const state = election.state as ElectionState

  if (!localAccessReady)
  {
    return <Spinner text="Checking your local credentials..." />
  }

  return (
    <div className="min-h-screen bg-black flex items-center justify-center p-4">
      <div className="w-full max-w-md space-y-6">
        {/* Navigation */}
        <div>
          {hasIsegoSession && (
            <Link
              to="/dashboard"
              className="text-zinc-500 text-xs tracking-wide uppercase hover:text-zinc-300"
            >
              &larr; Dashboard
            </Link>
          )}
          <h1 className="text-white text-xl font-semibold mt-2 tracking-tight">{election.title}</h1>
          {election.description && (
            <p className="text-zinc-400 text-sm mt-1 leading-relaxed">{election.description}</p>
          )}
        </div>

        {/* State badge */}
        <div className="flex items-center gap-2">
          <StateBadge state={state} />
          {state === 'VOTING' && (
            <span className="text-xs text-zinc-500">
              {election.votesCount} vote{election.votesCount !== 1 ? 's' : ''} cast
            </span>
          )}
        </div>

        <ElectionGateStateView
          election={election}
          electionId={electionId!}
          secretExists={secretExists}
          merklePathReady={merklePathReady}
          hasReceipt={hasReceipt}
        />

        {/* Election info */}
        <div className="border-t border-[#1f1f1f] pt-4">
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <span className="text-zinc-600 block mb-0.5">Options</span>
              <span className="text-zinc-300">{election.options.length}</span>
            </div>
            <div>
              <span className="text-zinc-600 block mb-0.5">Registered voters</span>
              <span className="text-zinc-300">{election.registeredVotersCount}</span>
            </div>
            <div>
              <span className="text-zinc-600 block mb-0.5">Opens</span>
              <span className="text-zinc-300">{formatEuropeanDateTime(election.openTime)}</span>
            </div>
            <div>
              <span className="text-zinc-600 block mb-0.5">Closes</span>
              <span className="text-zinc-300">{formatEuropeanDateTime(election.closeTime)}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

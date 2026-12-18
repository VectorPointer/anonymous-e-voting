import { useQuery } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'
import { useParams, Link } from 'react-router-dom'
import * as relayerClient from '../../clients/relayerClient'
import * as electionsClient from '../../clients/electionsClient'
import { useElection } from '../../hooks'
import { loadCommitment, loadReceipt } from '../../lib/storage'
import { Alert, Spinner } from '../../components'
import { APP_ROUTES } from '../../lib/routes'
import type { Election, RelayerVoteStatus, RelayerVoteStatusResponse, VoteReceipt } from '../../types'
import { VoterFlowShell } from './components'

type VerifyStep = 'loading' | 'ready' | 'no-receipt'

function CopyableField({ label, value }: { label: string; value: string })
{
  const [copied, setCopied] = useState(false)

  function handleCopy()
  {
    void navigator.clipboard.writeText(value)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <div>
      <div className="flex items-baseline justify-between mb-1">
        <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-zinc-600">
          {label}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          className="text-[10px] text-zinc-600 transition-colors hover:text-zinc-300"
        >
          {copied ? 'Copied!' : 'Copy'}
        </button>
      </div>
      <code className="block rounded-lg border border-white/6 bg-[#080808] px-3 py-2 text-xs font-mono text-zinc-400 break-all leading-5">
        {value}
      </code>
    </div>
  )
}

interface TallyEntry { option: string; votes: number; percent: number }

interface VoteStatusMeta {
  badge: string
  title: string
  description: string
  alertVariant: 'info' | 'success' | 'warning'
  badgeClassName: string
  iconClassName: string
}

function getVoteStatusMeta(status: RelayerVoteStatus): VoteStatusMeta {
  switch (status) {
    case 'confirmed':
      return {
        badge: 'On-chain',
        title: 'Vote confirmed on blockchain',
        description: 'Your encrypted vote has been anchored on-chain. Nobody can see how you voted.',
        alertVariant: 'success',
        badgeClassName: 'border-emerald-700/60 bg-emerald-900/20 text-emerald-300',
        iconClassName: 'border-emerald-700 bg-emerald-900/30 text-emerald-300',
      }
    case 'reverted':
      return {
        badge: 'Reverted',
        title: 'Blockchain submission reverted',
        description: 'The relayer accepted your vote, but the blockchain transaction reverted. The vote is not currently anchored on-chain.',
        alertVariant: 'warning',
        badgeClassName: 'border-amber-700/60 bg-amber-900/20 text-amber-300',
        iconClassName: 'border-amber-700 bg-amber-900/30 text-amber-300',
      }
    case 'pending':
      return {
        badge: 'Pending chain',
        title: 'Vote accepted by relayer',
        description: 'Your encrypted vote was accepted by the relayer and is waiting to be anchored on-chain.',
        alertVariant: 'info',
        badgeClassName: 'border-blue-700/60 bg-blue-900/20 text-blue-300',
        iconClassName: 'border-blue-700 bg-blue-900/30 text-blue-300',
      }
  }
}

function buildTally(election: Election | null): TallyEntry[] | null
{
  if (!election?.results || Object.keys(election.results).length === 0) {
    return null
  }
  const total = Object.values(election.results).reduce((sum, v) => sum + v, 0)
  const options = election.options.length > 0 ? election.options : Object.keys(election.results)
  return options.map((option) => {
    const votes = election.results?.[option] ?? 0
    const percent = total === 0 ? 0 : Math.round((votes / total) * 1000) / 10
    return { option, votes, percent }
  })
}

function TallyResults({ entries }: { entries: TallyEntry[] })
{
  const winnerVotes = Math.max(...entries.map((e) => e.votes))
  return (
    <div className="rounded-xl border border-white/8 bg-[#0b0b0c] p-4 space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-zinc-600">
          Final results
        </p>
        <span className="text-[10px] text-emerald-400">Tally published</span>
      </div>
      <ul className="space-y-3">
        {entries.map((entry) => {
          const isLeader = entry.votes === winnerVotes && entry.votes > 0
          return (
            <li key={entry.option} className="space-y-1">
              <div className="flex items-baseline justify-between text-xs">
                <span className={isLeader ? 'text-emerald-300 font-semibold' : 'text-zinc-300'}>
                  {entry.option}
                </span>
                <span className="text-zinc-500 font-mono">
                  {entry.votes} · {entry.percent.toFixed(1)}%
                </span>
              </div>
              <div className="h-2 rounded-full bg-[#050505] overflow-hidden border border-white/5">
                <div
                  className={`h-full transition-all ${isLeader ? 'bg-emerald-500' : 'bg-zinc-600'}`}
                  style={{ width: `${entry.percent}%` }}
                />
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

export function VerifyPage()
{
  const { electionId } = useParams<{ electionId: string }>()

  const [step, setStep] = useState<VerifyStep>('loading')
  const [receipt, setReceipt] = useState<VoteReceipt | null>(null)
  const [commitment, setCommitment] = useState<string | null>(null)
  const [showTechnical, setShowTechnical] = useState(false)

  const electionQuery = useElection(electionId, !!electionId)
  const election: Election | null = electionQuery.data ?? null

  useEffect(() =>
  {
    if (!electionId) {
      return
    }

    async function loadVoteReceipt()
    {
      if (!electionId) return

      const receiptResult = await loadReceipt(electionId)
      if (!receiptResult.ok)
      {
        setStep('no-receipt')
        return
      }

      setReceipt(receiptResult.value)

      const commitmentResult = await loadCommitment(electionId)
      if (commitmentResult.ok) {
        setCommitment(commitmentResult.value)
      }

      setStep('ready')
    }

    void loadVoteReceipt()
  }, [electionId])

  const tally = useMemo(() => buildTally(election), [election])
  const backHref = electionId ? APP_ROUTES.voterElection(electionId) : '/'
  const relayerUrl = election?.artifactsConfig?.relayerUrl ?? null

  const nullifierHex = useMemo(() => {
    if (!receipt) return null
    const raw = receipt.nullifier
    if (/^0x[a-fA-F0-9]{64}$/.test(raw)) return raw.toLowerCase()
    try {
      return `0x${BigInt(raw).toString(16).padStart(64, '0')}`
    } catch {
      return null
    }
  }, [receipt])

  const voteStatusQuery = useQuery({
    queryKey: ['vote-status', relayerUrl ?? '', receipt?.receiptId ?? ''],
    enabled: step === 'ready' && !!receipt && !!relayerUrl,
    queryFn: async () => {
      const result = await relayerClient.getVoteStatus(relayerUrl!, receipt!)
      if (!result.ok) {
        throw new Error(result.error.message)
      }
      return result.value
    },
    refetchInterval: (query) => {
      const status = (query.state.data as RelayerVoteStatusResponse | undefined)?.status
      return status === 'pending' ? 4000 : false
    },
  })

  const onChainStatusQuery = useQuery({
    queryKey: ['on-chain-vote-status', electionId ?? '', nullifierHex ?? ''],
    enabled: step === 'ready' && !!electionId && !!nullifierHex,
    queryFn: async () => {
      const result = await electionsClient.getOnChainVoteStatus(electionId!, nullifierHex!)
      if (!result.ok) {
        throw new Error(result.error.message)
      }
      return result.value
    },
    refetchInterval: (query) => {
      const data = query.state.data as { status: string } | undefined
      return data?.status === 'confirmed' ? false : 5000
    },
  })

  const relayerStatus = voteStatusQuery.data ?? null
  const onChainStatus = onChainStatusQuery.data ?? null
  const isConfirmedOnChain = onChainStatus?.status === 'confirmed' || relayerStatus?.status === 'confirmed'
  const effectiveStatus: RelayerVoteStatus = isConfirmedOnChain
    ? 'confirmed'
    : relayerStatus?.status ?? 'pending'
  const voteStatus: RelayerVoteStatusResponse | null = relayerStatus
    ? { ...relayerStatus, status: effectiveStatus, blockNumber: onChainStatus?.blockNumber ?? relayerStatus.blockNumber }
    : isConfirmedOnChain && receipt
      ? {
          receiptId: receipt.receiptId,
          txHash: onChainStatus?.txHash ?? receipt.txHash,
          acceptedAt: receipt.acceptedAt,
          portalElectionId: receipt.portalElectionId,
          nullifier: receipt.nullifier,
          status: 'confirmed',
          blockNumber: onChainStatus?.blockNumber ?? null,
          error: null,
        }
      : null
  const statusMeta = getVoteStatusMeta(effectiveStatus)
  const showRelayerError = voteStatusQuery.isError && !isConfirmedOnChain && !relayerStatus
  const receiptDescription = election
    ? `Receipt for "${election.title}"`
    : 'Track the relayer and blockchain state of your encrypted vote.'
  const displayedTxHash = voteStatus?.txHash ?? receipt?.txHash ?? null

  if (electionQuery.isLoading || step === 'loading')
  {
    return <Spinner text="Loading receipt..." />
  }

  if (step === 'no-receipt')
  {
    return (
      <VoterFlowShell
        eyebrow="Verification"
        title="No receipt found"
        description="This device does not have a vote receipt for this election. If you voted from another device, check there instead."
        backHref={backHref}
      >
        {tally && <TallyResults entries={tally} />}
        <Alert variant="warning">
          <p className="text-xs">
            A receipt is only available on the device and browser where you cast your vote.
          </p>
        </Alert>
        <div className="mt-4">
          <Link
            to={backHref}
            className="inline-flex text-sm text-zinc-300 hover:text-white"
          >
            &larr; Back to election
          </Link>
        </div>
      </VoterFlowShell>
    )
  }

  return (
    <VoterFlowShell
      eyebrow="Verification"
      title="Your vote receipt"
      description={receiptDescription}
      backHref={backHref}
    >
      <div className="space-y-5">
        <div className="flex flex-col items-center gap-2 py-2">
          <div className={`flex h-12 w-12 items-center justify-center rounded-full border ${statusMeta.iconClassName}`}>
            <span className="text-lg">{'\u2713'}</span>
          </div>
          <div className="text-center space-y-2">
            <span className={`inline-flex rounded-full border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.2em] ${statusMeta.badgeClassName}`}>
              {statusMeta.badge}
            </span>
            <div>
              <p className="text-sm font-medium text-white">{statusMeta.title}</p>
              <p className="mt-1 text-sm text-zinc-400">{statusMeta.description}</p>
            </div>
          </div>
        </div>

        {voteStatus && (
          <Alert variant={statusMeta.alertVariant}>
            {voteStatus.status === 'pending' && 'The relayer has your signed transaction and is waiting for blockchain confirmation.'}
            {voteStatus.status === 'confirmed' && 'The blockchain confirmed your vote transaction. Your receipt now has on-chain anchoring.'}
            {voteStatus.status === 'reverted' && `The blockchain rejected this vote transaction${voteStatus.error ? `: ${voteStatus.error}` : '.'}`}
          </Alert>
        )}

        {showRelayerError && (
          <Alert variant="warning">
            We could not refresh the remote vote status right now. Your signed local receipt is still stored on this device.
          </Alert>
        )}

        {tally && <TallyResults entries={tally} />}

        <div className="rounded-xl border border-white/8 bg-[#0b0b0c] p-4 space-y-2">
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-zinc-600">What does this prove?</p>
          <ul className="space-y-1.5 text-xs text-zinc-400 leading-5">
            <li className="flex gap-2">
              <span className="text-zinc-600 shrink-0">1.</span>
              <span>The <strong className="text-zinc-300">nullifier</strong> is your unique vote identifier. It prevents double-voting without revealing your identity.</span>
            </li>
            <li className="flex gap-2">
              <span className="text-zinc-600 shrink-0">2.</span>
              <span>The <strong className="text-zinc-300">census root</strong> confirms which census snapshot was used when you voted.</span>
            </li>
            <li className="flex gap-2">
              <span className="text-zinc-600 shrink-0">3.</span>
              <span>Your actual vote choice is <strong className="text-zinc-300">encrypted</strong> and cannot be read by anyone until the threshold decryption.</span>
            </li>
          </ul>
        </div>

        <div className="rounded-xl border border-white/8 bg-[#0b0b0c]">
          <button
            type="button"
            onClick={() => setShowTechnical((v) => !v)}
            className="flex w-full items-center justify-between px-4 py-3 text-left text-[10px] font-semibold uppercase tracking-[0.2em] text-zinc-500 hover:text-zinc-300 transition-colors"
            aria-expanded={showTechnical}
          >
            <span>Technical details</span>
            <span aria-hidden="true" className="text-zinc-600">{showTechnical ? '\u2212' : '+'}</span>
          </button>
          {showTechnical && receipt && (
            <div className="space-y-4 border-t border-white/6 p-4">
              <CopyableField label="Receipt ID" value={receipt.receiptId} />
              <CopyableField label="Nullifier" value={receipt.nullifier} />
              {commitment && <CopyableField label="Commitment" value={commitment} />}
              <CopyableField label="Census root" value={receipt.merkleRoot} />
              <div>
                <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-zinc-600 block mb-1">
                  Remote status
                </span>
                <span className="text-sm text-zinc-300">
                  {voteStatus?.status ?? 'pending'}
                </span>
              </div>
              <div>
                <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-zinc-600 block mb-1">
                  Submitted at
                </span>
                <span className="text-sm text-zinc-300">
                  {new Date(receipt.acceptedAt).toLocaleString()}
                </span>
              </div>
              {displayedTxHash
                ? <CopyableField label="Transaction hash" value={displayedTxHash} />
                : (
                    <div>
                      <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-zinc-600 block mb-1">
                        Transaction hash
                      </span>
                      <span className="text-sm text-zinc-400">Pending relayer broadcast</span>
                    </div>
                  )}
              {voteStatus?.blockNumber !== null && voteStatus?.blockNumber !== undefined && (
                <div>
                  <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-zinc-600 block mb-1">
                    Block number
                  </span>
                  <span className="text-sm text-zinc-300">{voteStatus.blockNumber}</span>
                </div>
              )}
            </div>
          )}
        </div>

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

import { useDeferredValue, useEffect, useMemo, useState } from 'react'
import { Alert, Button, Spinner, PageLayout, Section, InfoCard } from '@isego/ui'
import {
  lookupBlock,
  lookupTransaction,
  type BlockSummary,
  type CiphertextEntry,
  type DashboardConfig,
  type DashboardSnapshot,
  type EventSummary,
  type TransactionSummary,
} from '../lib/dashboard'
import { useAuditSnapshot } from '../hooks/useAuditSnapshot'
import { useSelection } from '../lib/selectionContext'
import { AuditNavbar } from '../components/layout/AuditNavbar'
import { AuditHeader } from '../components/audit/AuditHeader'
import { AuditDefinitionGrid } from '../components/audit/AuditDefinitionGrid'
import { AuditBars } from '../components/audit/AuditCharts'
import { AuditSearchBar } from '../components/audit/AuditSearchBar'
import { AuditBlocksTable } from '../components/audit/AuditBlocksTable'
import { AuditTransactionsTable } from '../components/audit/AuditTransactionsTable'
import { AuditEventsFeed } from '../components/audit/AuditEventsFeed'
import { AuditDetailDialog } from '../components/audit/AuditDetailDialog'
import { formatDateTime, formatNumber, shortHex } from '../lib/auditFormat'

function downloadCsvBlob(rows: string[][], filename: string): void {
  const csv = rows.map((row) => row.map((cell) => `"${cell.replace(/"/g, '""')}"`).join(',')).join('\n')
  const blob = new Blob([csv], { type: 'text/csv' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}

function downloadJsonBlob(data: unknown, filename: string): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}

function exportNullifiersCsv(events: readonly EventSummary[], portalElectionId: string): void {
  const rows: string[][] = [['Block', 'TxHash', 'LogIndex', 'Nullifier', 'ProtocolElectionId']]
  for (const event of events) {
    if (event.name !== 'VoteCast') continue
    rows.push([
      String(event.blockNumber),
      event.transactionHash,
      String(event.logIndex),
      String(event.details['nullifier'] ?? ''),
      String(event.details['protocolElectionId'] ?? ''),
    ])
  }
  downloadCsvBlob(rows, `nullifiers-${portalElectionId}.csv`)
}

function exportEventsJson(events: readonly EventSummary[], portalElectionId: string): void {
  downloadJsonBlob(events, `events-${portalElectionId}.json`)
}

interface DetailState {
  readonly title: string
  readonly payload: unknown
}

interface DefinitionItem {
  readonly label: string
  readonly value: string
  readonly mono?: boolean
}

type AuditTab = 'overview' | 'blocks' | 'events' | 'contracts' | 'node'

const AUDIT_TABS: { readonly id: AuditTab; readonly label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'blocks', label: 'Blocks & txs' },
  { id: 'events', label: 'Events' },
  { id: 'contracts', label: 'Contracts' },
  { id: 'node', label: 'Node' },
]

export function AuditDashboardPage() {
  const { sessionEmail, election, backToDashboard, signOut } = useSelection()
  const config = useMemo<DashboardConfig>(() => ({
    rpcPath: election.rpcUrl ?? '/rpc',
    electionAddress: election.electionContract,
    verifierAddress: election.verifierContract,
    blockLimit: 16,
    chainId: election.chainId ? Number.parseInt(election.chainId, 10) : null,
  }), [election])
  const { data: snapshot, isLoading, error } = useAuditSnapshot(config)
  const [txQuery, setTxQuery] = useState('')
  const [blockQuery, setBlockQuery] = useState('')
  const [eventQuery, setEventQuery] = useState('')
  const [hideEmptyBlocks, setHideEmptyBlocks] = useState(false)
  const [lookupBlockResult, setLookupBlockResult] = useState<BlockSummary | null>(null)
  const [lookupTransactionResult, setLookupTransactionResult] = useState<TransactionSummary | null>(null)
  const [lookupError, setLookupError] = useState<string | null>(null)
  const [isLookupLoading, setIsLookupLoading] = useState(false)
  const [activeTab, setActiveTab] = useState<AuditTab>('overview')
  const [detail, setDetail] = useState<DetailState | null>(null)

  const deferredTxQuery = useDeferredValue(txQuery.trim().toLowerCase())
  const deferredBlockQuery = useDeferredValue(blockQuery.trim().toLowerCase())
  const deferredEventQuery = useDeferredValue(eventQuery.trim().toLowerCase())

  useEffect(() => {
    setLookupBlockResult(null)
    setLookupTransactionResult(null)
    setLookupError(null)
  }, [election.portalElectionId])

  const filteredTransactions = useMemo(
    () => withLookupTransaction(snapshot?.recentTransactions ?? [], lookupTransactionResult)
      .filter((transaction) => matchesTransaction(transaction, deferredTxQuery)),
    [snapshot?.recentTransactions, lookupTransactionResult, deferredTxQuery],
  )
  const filteredBlocks = useMemo(
    () => withLookupBlock(snapshot?.blocks ?? [], lookupBlockResult).filter((block) => {
      if (hideEmptyBlocks && block.transactionCount === 0) {
        return false
      }

      return matchesBlock(block, deferredBlockQuery)
    }),
    [snapshot?.blocks, lookupBlockResult, deferredBlockQuery, hideEmptyBlocks],
  )
  const filteredActivityBlocks = useMemo(
    () => (snapshot?.activityBlocks ?? []).filter((block) => matchesBlock(block, deferredBlockQuery)),
    [snapshot?.activityBlocks, deferredBlockQuery],
  )
  const filteredEvents = useMemo(
    () => (snapshot?.events ?? []).filter((event) => matchesEvent(event, deferredEventQuery)),
    [snapshot?.events, deferredEventQuery],
  )
  const nullifierEvents = useMemo(
    () => (snapshot?.events ?? []).filter((event) => event.name === 'VoteCast'),
    [snapshot?.events],
  )
  const partialEvents = useMemo(
    () => (snapshot?.events ?? []).filter((event) => event.name === 'PartialDecryptionSubmitted'),
    [snapshot?.events],
  )

  async function recoverBlockFromChain() {
    if (!blockQuery.trim()) return
    setIsLookupLoading(true)
    setLookupError(null)
    try {
      const block = await lookupBlock(config, blockQuery)
      setLookupBlockResult(block)
      if (!block) {
        setLookupError('No block was found for that number or hash.')
      }
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : 'Could not recover the block from the RPC.')
    } finally {
      setIsLookupLoading(false)
    }
  }

  async function recoverTransactionFromChain() {
    if (!txQuery.trim()) return
    setIsLookupLoading(true)
    setLookupError(null)
    try {
      const transaction = await lookupTransaction(config, txQuery)
      setLookupTransactionResult(transaction)
      if (!transaction) {
        setLookupError('No mined transaction was found for that hash.')
      }
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : 'Could not recover the transaction from the RPC.')
    } finally {
      setIsLookupLoading(false)
    }
  }

  if (!snapshot && isLoading) {
    return <Spinner text="Loading the audit snapshot..." />
  }

  const status = error ? 'error' : snapshot ? 'live' : 'loading'
  const statusText = error ? 'Connection failed' : snapshot ? 'Live' : 'Connecting'
  const nodeDetails = buildNodeDetails(snapshot)
  const contractDetails = buildContractDetails(snapshot)
  const verifierDetails = buildVerifierDetails(snapshot)
  const metrics = buildMetrics(snapshot)
  const txBars = (snapshot?.blocks ?? []).slice(-12).map((block) => ({
    label: `#${block.number}`,
    value: block.transactionCount,
    display: String(block.transactionCount),
  }))
  const gasBars = (snapshot?.blocks ?? []).slice(-12).map((block) => ({
    label: `#${block.number}`,
    value: block.gasLimit > 0 ? (block.gasUsed / block.gasLimit) * 100 : 0,
    display: `${Math.round(block.gasLimit > 0 ? (block.gasUsed / block.gasLimit) * 100 : 0)}%`,
  }))

  return (
    <PageLayout navbar={<AuditNavbar email={sessionEmail} onSignOut={signOut} />} maxWidth="4xl" className="space-y-6 pb-12">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.24em] text-zinc-500">Election audit</p>
          <p className="mt-1 text-sm text-zinc-300">Persistent on-chain evidence for the selected election.</p>
        </div>
        <Button variant="secondary" size="sm" type="button" onClick={backToDashboard}>← Audit dashboard</Button>
      </div>

      <AuditHeader
        status={status}
        statusText={statusText}
        electionTitle={election.title}
        electionState={election.effectiveState}
        chainId={election.chainId}
        rpcPath={snapshot?.rpcPath ?? config.rpcPath}
        generatedAt={snapshot?.generatedAt ?? null}
        contractAddress={snapshot?.contract.address ?? null}
        verifierAddress={snapshot?.verifier.address ?? null}
      />

      {error ? (
        <Alert variant="error">
          {error instanceof Error ? error.message : 'The audit snapshot could not be loaded.'}
        </Alert>
      ) : null}

      {lookupError ? <Alert>{lookupError}</Alert> : null}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {metrics.map((metric) => (
          <InfoCard key={metric.label} label={metric.label} value={metric.value} />
        ))}
      </div>

      <AuditTabBar active={activeTab} onChange={setActiveTab} />

      {activeTab === 'overview' && (
        <div className="space-y-6">
          <Section title="Voting State" description="What matters for the election at a glance.">
            <div className="space-y-5">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <StatusCard label="Phase" value={snapshot?.contract.phase ?? '-'} tone={phaseTone(snapshot?.contract.phase)} />
                <InfoCard label="Votes" value={String(snapshot?.contract.voteCount ?? '-')} />
                <InfoCard label="Burned nullifiers" value={String(nullifierEvents.length)} />
                <InfoCard label="Partial decryptions" value={`${snapshot?.contract.partialCount ?? '-'}/${snapshot?.contract.threshold ?? '-'}`} />
              </div>

              <AuditChecklist snapshot={snapshot} nullifierCount={nullifierEvents.length} />
            </div>
          </Section>

          <Section title="Downloads" description="Export on-chain audit evidence for offline verification.">
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                size="sm"
                type="button"
                disabled={nullifierEvents.length === 0}
                onClick={() => exportNullifiersCsv(nullifierEvents, election.portalElectionId)}
              >
                Nullifiers CSV
              </Button>
              <Button
                variant="secondary"
                size="sm"
                type="button"
                disabled={(snapshot?.events.length ?? 0) === 0}
                onClick={() => exportEventsJson(snapshot?.events ?? [], election.portalElectionId)}
              >
                All events JSON
              </Button>
            </div>
          </Section>

          <div className="grid gap-6 lg:grid-cols-2">
            <Section title="Burned Nullifiers" description="Latest accepted votes from VoteCast events.">
              <AuditMiniList
                title="Nullifier trail"
                empty="No VoteCast events have been emitted yet."
                rows={nullifierEvents.slice(0, 8).map((event) => ({
                  id: `${event.transactionHash}-${event.logIndex}`,
                  primary: String(event.details.nullifier ?? '-'),
                  secondary: `Block #${event.blockNumber} · ${shortHex(event.transactionHash, 10)}`,
                  payload: event,
                }))}
                onSelect={(event) => setDetail({ title: `VoteCast ${shortHex(event.transactionHash, 12)}`, payload: event })}
              />
            </Section>

            <Section title="Tally Progress" description="Partial decryptions and finalization signals.">
              <AuditMiniList
                title="Tally trail"
                empty="No tally events have been emitted yet."
                rows={partialEvents.slice(0, 8).map((event) => ({
                  id: `${event.transactionHash}-${event.logIndex}`,
                  primary: `Authority ${String(event.details.authorityIndex ?? '-')}`,
                  secondary: `Block #${event.blockNumber} · ${shortHex(event.transactionHash, 10)}`,
                  payload: event,
                }))}
                onSelect={(event) => setDetail({ title: `Partial decryption ${shortHex(event.transactionHash, 12)}`, payload: event })}
              />
            </Section>
          </div>
        </div>
      )}

      {activeTab === 'blocks' && (
        <div className="space-y-6">
          <Section title="Relevant Blocks" description="Blocks with voting-contract events. They stay visible even after the recent window moves on.">
            <div className="space-y-4">
              <AuditSearchBar
                value={blockQuery}
                onChange={setBlockQuery}
                onClear={() => setBlockQuery('')}
                placeholder="Search relevant blocks or recover by number/hash"
                actions={(
                  <Button
                    variant="secondary"
                    type="button"
                    onClick={recoverBlockFromChain}
                    disabled={isLookupLoading || blockQuery.trim().length === 0}
                  >
                    Recover
                  </Button>
                )}
              />
              <AuditBlocksTable
                rows={filteredActivityBlocks.length > 0 ? filteredActivityBlocks : filteredBlocks}
                emptyMessage="No relevant blocks match the current filters. Use Recover for an arbitrary historical block."
                onSelect={(block) => setDetail({ title: `Block #${block.number}`, payload: block })}
              />
            </div>
          </Section>

          <div className="grid gap-6 lg:grid-cols-2">
            <Section title="Recent Block Sample" description="Live node window for network monitoring.">
              <div className="space-y-4">
                <Button
                  variant={hideEmptyBlocks ? 'primary' : 'secondary'}
                  size="sm"
                  type="button"
                  onClick={() => setHideEmptyBlocks((current) => !current)}
                >
                  {hideEmptyBlocks ? 'Show empty blocks' : 'Hide empty blocks'}
                </Button>
                <AuditBlocksTable
                  rows={filteredBlocks}
                  emptyMessage={hideEmptyBlocks ? 'No non-empty blocks match the current filters.' : undefined}
                  onSelect={(block) => setDetail({ title: `Block #${block.number}`, payload: block })}
                />
              </div>
            </Section>

            <Section title="Transactions" description="Recent sample plus direct recovery by transaction hash.">
              <div className="space-y-4">
                <AuditSearchBar
                  value={txQuery}
                  onChange={setTxQuery}
                  onClear={() => setTxQuery('')}
                  placeholder="Search tx hash, account, function or block"
                  actions={(
                    <Button
                      variant="secondary"
                      type="button"
                      onClick={recoverTransactionFromChain}
                      disabled={isLookupLoading || txQuery.trim().length === 0}
                    >
                      Recover
                    </Button>
                  )}
                />
                <AuditTransactionsTable
                  rows={filteredTransactions}
                  onSelect={(transaction) => setDetail({ title: `Transaction ${shortHex(transaction.hash, 14)}`, payload: transaction })}
                />
              </div>
            </Section>
          </div>
        </div>
      )}

      {activeTab === 'events' && (
        <Section title="Contract Timeline" description="Historical voting contract events, searchable by nullifier, block, tx or authority.">
          <div className="space-y-4">
            <AuditSearchBar
              value={eventQuery}
              onChange={setEventQuery}
              onClear={() => setEventQuery('')}
              placeholder="Search events: nullifier, tx, block, event name or authority"
            />
            <AuditEventsFeed rows={filteredEvents} />
          </div>
        </Section>
      )}

      {activeTab === 'contracts' && (
        <div className="space-y-6">
          <Section title="Smart Contracts" description="Canonical addresses and contract configuration.">
            <div className="grid gap-5 lg:grid-cols-2">
              <div>
                <h3 className="mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-zinc-500">Voting Contract</h3>
                <AuditDefinitionGrid items={contractDetails} />
              </div>
              <div>
                <h3 className="mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-zinc-500">ZK Verifier</h3>
                <AuditDefinitionGrid items={verifierDetails} />
              </div>
            </div>
          </Section>

          <Section
            title="Accumulated Ciphertexts"
            description="ElGamal ciphertexts per candidate — updated live as votes are cast. Each vote homomorphically adds to these values. They are never zero after the first vote."
          >
            <AuditCiphertexts ciphertexts={snapshot?.contract.ciphertexts ?? []} />
          </Section>

          <Section title="Integrity Checks" description="Quick checks normally expected in blockchain audit explorers.">
            <AuditChecklist snapshot={snapshot} nullifierCount={nullifierEvents.length} />
          </Section>
        </div>
      )}

      {activeTab === 'node' && (
        <div className="space-y-6">
          <Section title="Besu Node" description="Network health, synchronization and chain telemetry.">
            <AuditDefinitionGrid items={nodeDetails} />
          </Section>
          <div className="grid gap-6 lg:grid-cols-2">
            <Section title="Transactions Per Block" description="Recent throughput for node-level activity.">
              <AuditBars bars={txBars} />
            </Section>
            <Section title="Gas Usage" description="Percentage of gas consumed in sampled blocks.">
              <AuditBars bars={gasBars} warm />
            </Section>
          </div>
        </div>
      )}

      {detail ? <AuditDetailDialog title={detail.title} payload={detail.payload} onClose={() => setDetail(null)} /> : null}
    </PageLayout>
  )
}

function AuditTabBar({ active, onChange }: { readonly active: AuditTab; readonly onChange: (tab: AuditTab) => void }) {
  return (
    <div className="flex gap-1 overflow-x-auto rounded-xl border border-white/[0.06] bg-[#0a0a0b] p-1">
      {AUDIT_TABS.map((tab) => (
        <button
          key={tab.id}
          type="button"
          onClick={() => onChange(tab.id)}
          className={`shrink-0 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors ${
            active === tab.id
              ? 'bg-blue-500/15 text-blue-100 ring-1 ring-blue-400/20'
              : 'text-zinc-500 hover:text-zinc-300'
          }`}
        >
          {tab.label}
        </button>
      ))}
    </div>
  )
}

function StatusCard({ label, value, tone }: { readonly label: string; readonly value: string; readonly tone: 'green' | 'blue' | 'amber' | 'zinc' }) {
  const className = tone === 'green'
    ? 'border-emerald-700/40 bg-emerald-950/20 text-emerald-100'
    : tone === 'blue'
      ? 'border-blue-700/40 bg-blue-950/20 text-blue-100'
      : tone === 'amber'
        ? 'border-amber-700/40 bg-amber-950/20 text-amber-100'
        : 'border-white/[0.06] bg-white/[0.03] text-zinc-100'

  return (
    <div className={`rounded-2xl border px-4 py-3.5 ${className}`}>
      <p className="text-[10px] font-medium uppercase tracking-[0.2em] opacity-70">{label}</p>
      <p className="mt-1.5 text-base font-semibold tabular-nums">{value}</p>
    </div>
  )
}

function AuditChecklist({ snapshot, nullifierCount }: { readonly snapshot: DashboardSnapshot | undefined; readonly nullifierCount: number }) {
  const contract = snapshot?.contract
  const verifier = snapshot?.verifier
  const checks = [
    {
      label: 'Voting contract deployed',
      ok: contract?.available === true,
      detail: contract?.address ? shortHex(contract.address, 10) : (contract?.error ?? 'Unavailable'),
    },
    {
      label: 'Verifier deployed',
      ok: verifier?.available === true,
      detail: verifier?.address ? shortHex(verifier.address, 10) : (verifier?.error ?? 'Unavailable'),
    },
    {
      label: 'Verifier input layout matches candidates',
      ok: contract?.expectedPublicInputCount !== null
        && contract?.expectedPublicInputCount !== undefined
        && verifier?.nPub !== null
        && verifier?.nPub !== undefined
        && contract.expectedPublicInputCount === verifier.nPub,
      detail: `contract ${contract?.expectedPublicInputCount ?? '-'} · verifier ${verifier?.nPub ?? '-'}`,
    },
    {
      label: 'Vote count matches burned nullifiers',
      ok: contract?.voteCount === nullifierCount,
      detail: `votes ${contract?.voteCount ?? '-'} · nullifiers ${nullifierCount}`,
    },
    {
      label: 'Tally threshold reachable',
      ok: contract?.threshold !== null
        && contract?.threshold !== undefined
        && contract?.authorityCount !== null
        && contract?.authorityCount !== undefined
        && contract.threshold <= contract.authorityCount,
      detail: `threshold ${contract?.threshold ?? '-'} · authorities ${contract?.authorityCount ?? '-'}`,
    },
  ]

  return (
    <div className="grid gap-3 lg:grid-cols-2">
      {checks.map((check) => (
        <div
          key={check.label}
          className={`rounded-2xl border px-4 py-3 ${
            check.ok ? 'border-emerald-800/40 bg-emerald-950/15' : 'border-amber-800/40 bg-amber-950/15'
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <p className="text-sm font-medium text-white">{check.label}</p>
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.14em] ${check.ok ? 'bg-emerald-500/10 text-emerald-200' : 'bg-amber-500/10 text-amber-200'}`}>
              {check.ok ? 'OK' : 'Review'}
            </span>
          </div>
          <p className="mt-1 text-xs text-zinc-500">{check.detail}</p>
        </div>
      ))}
    </div>
  )
}

function phaseTone(phase: string | null | undefined): 'green' | 'blue' | 'amber' | 'zinc' {
  if (phase === 'VotingOpen') return 'green'
  if (phase === 'VotingClosed') return 'blue'
  if (phase === 'Pending') return 'amber'
  return 'zinc'
}

interface MiniListRow {
  readonly id: string
  readonly primary: string
  readonly secondary: string
  readonly payload: EventSummary
}

function AuditMiniList({
  title,
  empty,
  rows,
  onSelect,
}: {
  readonly title: string
  readonly empty: string
  readonly rows: readonly MiniListRow[]
  readonly onSelect: (payload: EventSummary) => void
}) {
  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-3">
        <h3 className="text-xs font-semibold uppercase tracking-[0.18em] text-zinc-500">{title}</h3>
        <span className="text-xs text-zinc-600">{rows.length}</span>
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-zinc-500">{empty}</p>
      ) : (
        <div className="divide-y divide-white/[0.05] overflow-hidden rounded-xl border border-white/[0.06] bg-[#090909]">
          {rows.map((row) => (
            <button
              key={row.id}
              type="button"
              className="w-full px-3 py-2.5 text-left hover:bg-white/[0.02]"
              onClick={() => onSelect(row.payload)}
            >
              <span className="block break-all font-mono text-xs text-white">{row.primary}</span>
              <span className="mt-0.5 block text-xs text-zinc-500">{row.secondary}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function buildNodeDetails(snapshot: DashboardSnapshot | undefined): readonly DefinitionItem[] {
  if (!snapshot) {
    return []
  }

  return [
    { label: 'Client Version', value: snapshot.node.clientVersion },
    { label: 'Latest Block Hash', value: snapshot.node.latestBlockHash, mono: true },
    { label: 'Gas Price', value: `${formatNumber(snapshot.node.gasPriceWei)} wei` },
    { label: 'Syncing', value: snapshot.node.syncing === false ? 'No' : JSON.stringify(snapshot.node.syncing) },
    { label: 'Txpool Local', value: String(snapshot.txpool.localCount) },
    { label: 'Txpool Remote', value: String(snapshot.txpool.remoteCount) },
  ]
}

function buildContractDetails(snapshot: DashboardSnapshot | undefined): readonly DefinitionItem[] {
  const contract = snapshot?.contract
  if (!contract?.available) {
    return [{ label: 'Status', value: contract?.error ?? 'No voting contract is configured.' }]
  }

  return [
    { label: 'Address', value: contract.address ?? '-', mono: true },
    { label: 'Owner', value: contract.owner ?? '-', mono: true },
    { label: 'Verifier', value: contract.verifier ?? '-', mono: true },
    { label: 'Protocol Election Id', value: contract.protocolElectionId ?? '-', mono: true },
    { label: 'Merkle Root', value: contract.merkleRoot ?? '-', mono: true },
    { label: 'Snapshot Hash', value: contract.snapshotHash ?? '-', mono: true },
    { label: 'Candidates', value: String(contract.candidateCount ?? '-') },
    { label: 'Expected nPub', value: String(contract.expectedPublicInputCount ?? '-') },
    { label: 'Voting Start', value: formatDateTime(contract.votingStartsAt) },
    { label: 'Voting End', value: formatDateTime(contract.votingEndsAt) },
    { label: 'Phase', value: contract.phase ?? '-' },
    { label: 'Threshold', value: String(contract.threshold ?? '-') },
    { label: 'Authorities', value: String(contract.authorityCount ?? '-') },
    { label: 'Votes', value: String(contract.voteCount ?? '-') },
    { label: 'Partial Decrypts', value: String(contract.partialCount ?? '-') },
    { label: 'Finalized', value: contract.finalized ? 'Yes' : 'No' },
    { label: 'Message Points', value: String(contract.messagePointCount ?? '-') },
  ]
}

function buildVerifierDetails(snapshot: DashboardSnapshot | undefined): readonly DefinitionItem[] {
  const verifier = snapshot?.verifier
  if (!verifier?.available) {
    return [{ label: 'Status', value: verifier?.error ?? 'No verifier is configured.' }]
  }

  return [
    { label: 'Address', value: verifier.address ?? '-', mono: true },
    { label: 'Owner', value: verifier.owner ?? 'Not exposed by the ABI', mono: true },
    { label: 'nPub', value: String(verifier.nPub ?? '-') },
    { label: 'Candidates', value: verifier.candidateCount === null ? 'Not derivable' : String(verifier.candidateCount) },
  ]
}

function buildMetrics(snapshot: DashboardSnapshot | undefined) {
  const contract = snapshot?.contract
  const pendingCount = (snapshot?.txpool.localCount ?? 0) + (snapshot?.txpool.remoteCount ?? 0)

  return [
    {
      label: 'Latest block',
      value: String(snapshot?.node.latestBlock ?? '-'),
    },
    {
      label: 'Sample transactions',
      value: String(snapshot?.recentTransactions.length ?? '-'),
    },
    {
      label: 'Contract events',
      value: String(snapshot?.events.length ?? '-'),
    },
    {
      label: 'On-chain votes',
      value: String(contract?.voteCount ?? '-'),
    },
    {
      label: 'Pending mempool',
      value: String(pendingCount),
    },
    {
      label: 'Peers',
      value: String(snapshot?.node.peerCount ?? '-'),
    },
    {
      label: 'Tally status',
      value: contract?.tallyStatus ?? '-',
    },
  ]
}

function matchesTransaction(transaction: TransactionSummary, query: string): boolean {
  if (!query) {
    return true
  }
  const haystack = [
    transaction.hash,
    transaction.from,
    transaction.to,
    transaction.functionName,
    transaction.contractLabel,
    String(transaction.blockNumber),
    transaction.status === 1 ? 'success' : 'reverted',
  ].join(' ').toLowerCase()
  return haystack.includes(query)
}

function matchesBlock(block: BlockSummary, query: string): boolean {
  if (!query) {
    return true
  }
  const haystack = [String(block.number), block.hash, block.miner ?? ''].join(' ').toLowerCase()
  return haystack.includes(query)
}

function matchesEvent(event: EventSummary, query: string): boolean {
  if (!query) {
    return true
  }
  const haystack = [
    event.name,
    event.contractLabel,
    event.address,
    String(event.blockNumber),
    event.transactionHash,
    event.summary,
    ...Object.entries(event.details).flatMap(([key, value]) => [key, Array.isArray(value) ? value.join(' ') : String(value)]),
  ].join(' ').toLowerCase()
  return haystack.includes(query)
}

function withLookupBlock(blocks: readonly BlockSummary[], lookup: BlockSummary | null): readonly BlockSummary[] {
  if (!lookup || blocks.some((block) => block.hash === lookup.hash)) {
    return blocks
  }
  return [...blocks, lookup].sort((left, right) => left.number - right.number)
}

function withLookupTransaction(
  transactions: readonly TransactionSummary[],
  lookup: TransactionSummary | null,
): readonly TransactionSummary[] {
  if (!lookup || transactions.some((transaction) => transaction.hash === lookup.hash)) {
    return transactions
  }
  return [lookup, ...transactions]
}

function AuditCiphertexts({ ciphertexts }: { readonly ciphertexts: readonly CiphertextEntry[] }) {
  if (ciphertexts.length === 0) {
    return <p className="text-sm text-zinc-500">No candidates configured or contract unavailable.</p>
  }

  return (
    <div className="space-y-3">
      <p className="text-xs text-zinc-600">
        Each ciphertext is an ElGamal point pair <span className="font-mono">(R, C)</span> in Baby Jubjub.
        R is the randomness commitment; C is the accumulated encrypted vote.
        Both change with every new vote — refreshing this page shows the current state.
      </p>
      <div className="divide-y divide-white/[0.05] overflow-hidden rounded-xl border border-white/[0.06] bg-[#090909]">
        {ciphertexts.map((ct) => (
          <details key={ct.candidateIndex} className="group">
            <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 hover:bg-white/[0.02]">
              <span className="w-28 shrink-0 text-xs font-medium text-zinc-500">
                Candidate {ct.candidateIndex}
              </span>
              <span className="flex-1 font-mono text-xs text-zinc-400 truncate">
                R=({ct.Rx.slice(0, 14)}…, {ct.Ry.slice(0, 14)}…)
              </span>
              <svg
                className="h-3.5 w-3.5 shrink-0 text-zinc-600 transition-transform group-open:rotate-180"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
              </svg>
            </summary>
            <div className="border-t border-white/[0.04] bg-black/20 px-4 pb-4 pt-3">
              <dl className="divide-y divide-white/[0.04]">
                <div className="flex gap-4 py-2">
                  <dt className="w-8 shrink-0 pt-0.5 text-[10px] font-medium uppercase tracking-[0.14em] text-zinc-500">Rx</dt>
                  <dd className="min-w-0 break-all font-mono text-xs text-zinc-200">{ct.Rx}</dd>
                </div>
                <div className="flex gap-4 py-2">
                  <dt className="w-8 shrink-0 pt-0.5 text-[10px] font-medium uppercase tracking-[0.14em] text-zinc-500">Ry</dt>
                  <dd className="min-w-0 break-all font-mono text-xs text-zinc-200">{ct.Ry}</dd>
                </div>
                <div className="flex gap-4 py-2">
                  <dt className="w-8 shrink-0 pt-0.5 text-[10px] font-medium uppercase tracking-[0.14em] text-zinc-500">Cx</dt>
                  <dd className="min-w-0 break-all font-mono text-xs text-zinc-200">{ct.Cx}</dd>
                </div>
                <div className="flex gap-4 py-2">
                  <dt className="w-8 shrink-0 pt-0.5 text-[10px] font-medium uppercase tracking-[0.14em] text-zinc-500">Cy</dt>
                  <dd className="min-w-0 break-all font-mono text-xs text-zinc-200">{ct.Cy}</dd>
                </div>
              </dl>
            </div>
          </details>
        ))}
      </div>
    </div>
  )
}

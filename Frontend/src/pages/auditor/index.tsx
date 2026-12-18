import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import {
  Alert,
  AuditorElectionCard,
  Button,
  Navbar,
  PageLayout,
  ResultsBar,
  Spinner,
  StateBadge,
} from '../../components'
import { useAuthGuard, useElection, useElectionAccess, useMyElections } from '../../hooks'
import { formatEuropeanDate } from '../../lib/dates'
import { APP_ROUTES } from '../../lib/routes'
import { getAuditAppUrl } from '../../lib/auditApp'
import { downloadCsvFile, downloadJsonFile } from '../../lib/download'
import { getStoredToken, resolveBackendUrl } from '../../clients/httpClient'
import { AUDIT_ENDPOINTS } from '../../clients/endpoints'
import { AccessDeniedPage } from '../index'
import type { ElectionState } from '../../types'

export function AuditorDashboardPage() {
  const navigate = useNavigate()
  const { isAuthenticated } = useAuthGuard()
  const { data, isLoading, error } = useMyElections(isAuthenticated)

  if (!isAuthenticated) return null

  return (
    <PageLayout navbar={<Navbar variant="dashboard" />}>
      <div className="mb-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.34em] text-zinc-500">Auditor workspace</p>
          <h1 className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">Audited elections</h1>
          <p className="max-w-2xl text-sm leading-6 text-zinc-400">
            Review election configuration and published results. Open the blockchain explorer for on-chain evidence.
          </p>
        </div>
        <Button variant="secondary" onClick={() => navigate(APP_ROUTES.workspace)}>
          All roles
        </Button>
      </div>

      {isLoading && <Spinner text="Loading audited elections..." inline />}

      {error && (
        <Alert>
          {error instanceof Error ? error.message : 'Failed to load audited elections'}
        </Alert>
      )}

      {data && data.asAuditor.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {data.asAuditor.map((election) => (
            <AuditorElectionCard key={election.portalElectionId} election={election} />
          ))}
        </div>
      )}

      {data && data.asAuditor.length === 0 && (
        <div className="rounded-xl border border-white/[0.06] bg-[#090909] px-5 py-8 text-center">
          <p className="text-sm font-medium text-zinc-300">No audited elections</p>
          <p className="mt-1 text-sm text-zinc-500">When you are assigned as auditor, elections will appear here.</p>
        </div>
      )}
    </PageLayout>
  )
}

export function AuditorElectionPage() {
  const { electionId } = useParams<{ electionId: string }>()
  const { isAuthenticated } = useAuthGuard()
  const accessQuery = useElectionAccess(electionId, 'auditor', isAuthenticated)
  const electionQuery = useElection(electionId, isAuthenticated && accessQuery.hasAccess)
  const auditUrl = electionId ? getAuditAppUrl(electionId) : null
  const [downloadError, setDownloadError] = useState<string | null>(null)
  const [downloading, setDownloading] = useState<string | null>(null)

  if (!isAuthenticated) return null

  if (accessQuery.isResolvingAccess) {
    return <Spinner text="Checking auditor access..." />
  }

  if (accessQuery.error) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-black px-6">
        <Alert>{accessQuery.error instanceof Error ? accessQuery.error.message : 'Failed to verify auditor access'}</Alert>
      </div>
    )
  }

  if (!accessQuery.hasAccess) return <AccessDeniedPage />

  const election = electionQuery.data

  async function fetchAuditJson(endpoint: string): Promise<unknown> {
    const token = getStoredToken()
    const response = await fetch(resolveBackendUrl(endpoint), token ? { headers: { Authorization: `Bearer ${token}` } } : {})
    if (!response.ok) throw new Error(`HTTP ${response.status}: ${response.statusText}`)
    return response.json()
  }

  async function handleDownload(label: string, action: () => Promise<void>) {
    setDownloadError(null)
    setDownloading(label)
    try {
      await action()
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : 'Download failed')
    } finally {
      setDownloading(null)
    }
  }

  async function downloadCensus() {
    if (!electionId) return
    await handleDownload('census', async () => {
      const data = await fetchAuditJson(AUDIT_ENDPOINTS.census(electionId))
      downloadJsonFile(data, `census-${electionId}.json`)
    })
  }

  async function downloadRoster() {
    if (!electionId) return
    await handleDownload('roster', async () => {
      const data = await fetchAuditJson(AUDIT_ENDPOINTS.roster(electionId)) as { roster?: Array<{ userId: string; used: boolean }> }
      const rows = [['User ID', 'Used'], ...(data.roster ?? []).map((r) => [r.userId, r.used ? 'yes' : 'no'])]
      downloadCsvFile(rows, `roster-${electionId}.csv`)
    })
  }

  async function downloadChainLog() {
    if (!electionId) return
    await handleDownload('chain-log', async () => {
      const data = await fetchAuditJson(AUDIT_ENDPOINTS.chainLog(electionId))
      downloadJsonFile(data, `chain-log-${electionId}.json`)
    })
  }

  return (
    <PageLayout navbar={<Navbar variant="detail" backHref={APP_ROUTES.auditorHome} backLabel="← Auditor workspace" />} maxWidth="4xl">
      {electionQuery.isLoading && <Spinner text="Loading election..." inline />}

      {electionQuery.error && (
        <Alert>{electionQuery.error instanceof Error ? electionQuery.error.message : 'Failed to load election'}</Alert>
      )}

      {election && (
        <div className="space-y-5">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
            <div className="min-w-0 space-y-1">
              <p className="text-xs uppercase tracking-[0.24em] text-zinc-500">Auditor view</p>
              <h1 className="truncate text-xl font-semibold text-white sm:text-2xl">{election.title}</h1>
              {election.description && <p className="max-w-3xl text-sm leading-6 text-zinc-400">{election.description}</p>}
            </div>
            <StateBadge state={election.state as ElectionState} className="shrink-0 px-2.5 py-1" />
          </div>

          {/* Stats — single row, no individual cards */}
          <div className="grid grid-cols-2 divide-x divide-white/[0.06] overflow-hidden rounded-xl border border-white/[0.06] bg-[#090909] sm:grid-cols-4">
            <StatCell label="Votes" value={String(election.votesCount)} />
            <StatCell label="Registered" value={String(election.registeredVotersCount)} />
            <StatCell label="Roster" value={String(election.rosterCount)} />
            <StatCell label="Options" value={String(election.options.length)} />
          </div>

          {/* Details — table rows */}
          <div className="overflow-hidden rounded-xl border border-white/[0.06] bg-[#090909]">
            <h2 className="px-4 pt-4 text-xs font-semibold uppercase tracking-[0.24em] text-zinc-500">Election details</h2>
            <dl className="mt-2 divide-y divide-white/[0.05] px-4 pb-3">
              <FactRow label="Opens" value={formatEuropeanDate(election.openTime)} />
              <FactRow label="Closes" value={formatEuropeanDate(election.closeTime)} />
              <FactRow label="Merkle root" value={election.merkleRoot ?? 'Not published'} mono />
              <FactRow label="Snapshot hash" value={election.snapshotHash ?? 'Not published'} mono />
            </dl>
          </div>

          {/* Downloads */}
          <div className="overflow-hidden rounded-xl border border-white/[0.06] bg-[#090909] p-4">
            <h2 className="text-xs font-semibold uppercase tracking-[0.24em] text-zinc-500">Downloads</h2>
            <p className="mt-1 text-xs text-zinc-600">
              Files for offline audit verification. Census and roster may contain voter identifiers.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                variant="secondary"
                size="sm"
                type="button"
                disabled={downloading === 'census'}
                onClick={downloadCensus}
              >
                {downloading === 'census' ? 'Downloading…' : 'Census snapshot JSON'}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                type="button"
                disabled={downloading === 'roster'}
                onClick={downloadRoster}
              >
                {downloading === 'roster' ? 'Downloading…' : 'Roster CSV'}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                type="button"
                disabled={downloading === 'chain-log'}
                onClick={downloadChainLog}
              >
                {downloading === 'chain-log' ? 'Downloading…' : 'Chain log JSON'}
              </Button>
            </div>
            {downloadError && <p className="mt-2 text-xs text-red-400">{downloadError}</p>}
          </div>

          {/* Results */}
          {election.results ? (
            <div className="overflow-hidden rounded-xl border border-white/[0.06] bg-[#090909] p-4">
              <h2 className="mb-4 text-xs font-semibold uppercase tracking-[0.24em] text-zinc-500">Published results</h2>
              <ResultsBar options={election.options} results={election.results} totalVotes={election.votesCount} />
            </div>
          ) : null}

          {/* Blockchain explorer link */}
          <div className="flex flex-wrap gap-3">
            {auditUrl ? (
              <a
                href={auditUrl}
                className="rounded-xl border border-white bg-white px-4 py-2 text-sm font-medium text-black transition-colors hover:bg-zinc-200"
              >
                Open blockchain explorer
              </a>
            ) : (
              <span className="text-sm text-zinc-500">Blockchain explorer URL is not configured.</span>
            )}
          </div>
        </div>
      )}
    </PageLayout>
  )
}

function StatCell({ label, value }: { readonly label: string; readonly value: string }) {
  return (
    <div className="px-4 py-3">
      <p className="text-[10px] font-medium uppercase tracking-[0.2em] text-zinc-500">{label}</p>
      <p className="mt-1 text-lg font-semibold tabular-nums text-white">{value}</p>
    </div>
  )
}

function FactRow({ label, value, mono = false }: { readonly label: string; readonly value: string; readonly mono?: boolean }) {
  return (
    <div className="flex items-baseline gap-4 py-2.5">
      <dt className="w-32 shrink-0 text-xs font-medium text-zinc-500">{label}</dt>
      <dd className={`min-w-0 flex-1 break-words text-sm text-white ${mono ? 'font-mono' : ''}`.trim()}>{value}</dd>
    </div>
  )
}

import { inspectAuditInfrastructure } from './dashboard'
import { UnauthorizedError } from './auth'
import type { AuditableElectionSummary } from '../../../Shared/audit/contracts.js'

export type AuditableElection = AuditableElectionSummary

export interface AuditableElectionWorkspace {
  elections: AuditableElection[]
  hiddenCount: number
}

const SELECTED_KEY = 'isego_audit.selectedPortalElectionId'
const REQUESTED_ID_QUERY = 'portalElectionId'

export function getRequestedElectionId(): string | null {
  if (typeof window === 'undefined') return null

  const requested = new URL(window.location.href).searchParams.get(REQUESTED_ID_QUERY)
  return requested && requested.trim().length > 0 ? requested.trim() : null
}

export function setRequestedElectionId(id: string | null): void {
  if (typeof window === 'undefined') return

  const url = new URL(window.location.href)
  if (id) {
    url.searchParams.set(REQUESTED_ID_QUERY, id)
  } else {
    url.searchParams.delete(REQUESTED_ID_QUERY)
  }

  window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`)
}

export function getSelectedElectionId(): string | null {
  if (typeof window === 'undefined') return null
  return window.sessionStorage.getItem(SELECTED_KEY)
}

export function setSelectedElectionId(id: string | null): void {
  if (typeof window === 'undefined') return
  if (id) {
    window.sessionStorage.setItem(SELECTED_KEY, id)
  } else {
    window.sessionStorage.removeItem(SELECTED_KEY)
  }
}

export async function fetchAuditableElections(accessToken: string): Promise<AuditableElectionWorkspace> {
  const res = await fetch('/api/audit/my-elections', {
    headers: { Authorization: `Bearer ${accessToken}` },
    credentials: 'same-origin',
  })

  if (res.status === 401 || res.status === 403) {
    throw new UnauthorizedError()
  }

  if (!res.ok) {
    throw new Error(await readErrorMessage(res))
  }

  const body = await res.json() as { elections: AuditableElection[] }
  const elections = body.elections
    .filter((election) => election.role === 'AUDITOR')
    .sort(compareAuditableElections)

  const checks = await Promise.all(elections.map(async (election) => {
    const status = await inspectAuditInfrastructure({
      rpcPath: election.rpcUrl,
      electionAddress: election.electionContract,
      chainId: parseChainId(election.chainId),
    })

    return { election, available: status.available }
  }))

  return {
    elections: checks.filter((item) => item.available).map((item) => item.election),
    hiddenCount: checks.filter((item) => !item.available).length,
  }
}

function parseChainId(value: string | null): number | null {
  if (!value) {
    return null
  }

  const parsed = Number.parseInt(value, 10)
  return Number.isInteger(parsed) ? parsed : null
}

function compareAuditableElections(left: AuditableElection, right: AuditableElection): number {
  const closeTimeOrder = new Date(right.closeTime).getTime() - new Date(left.closeTime).getTime()
  if (closeTimeOrder !== 0) {
    return closeTimeOrder
  }

  return left.title.localeCompare(right.title)
}

async function readErrorMessage(response: Response): Promise<string> {
  try {
    const body = await response.json() as { error?: string; message?: string }
    return body.error ?? body.message ?? `Backend responded with ${response.status}.`
  } catch {
    return `Backend responded with ${response.status}.`
  }
}

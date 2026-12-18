import { env } from '../../config/env.js'
import { BadRequestError, NotFoundError } from '../../lib/errors.js'

interface CaErrorBody {
  message?: string
  error?: string
}

export interface CaRosterEntry {
  userId: string
  used: boolean
}

export interface CaCensusSnapshot {
  specVersion: string
  portalElectionId: string
  protocolElectionId: string
  merkleTreeDepth: number
  commitmentCount: number
  commitments: string[]
}

export interface CaAuditRosterResponse {
  portalElectionId: string
  roster: CaRosterEntry[]
}

export interface CaAuditRegistrationsResponse {
  portalElectionId: string
  roster: CaRosterEntry[]
  commitments: string[]
}

export interface CaAuditCensusResponse {
  portalElectionId: string
  snapshot: CaCensusSnapshot
}

export class CaAuditClientService {
  async getRoster(portalElectionId: string, accessToken: string): Promise<CaAuditRosterResponse> {
    const data = await this.get<CaAuditRosterResponse>(portalElectionId, 'audit/roster', accessToken)
    if (!Array.isArray(data.roster)) {
      throw new BadRequestError('CA audit roster returned an invalid response')
    }
    return data
  }

  async getRegistrations(portalElectionId: string, accessToken: string): Promise<CaAuditRegistrationsResponse> {
    const data = await this.get<CaAuditRegistrationsResponse>(portalElectionId, 'audit/registrations', accessToken)
    if (!Array.isArray(data.roster) || !Array.isArray(data.commitments)) {
      throw new BadRequestError('CA audit registrations returned an invalid response')
    }
    return data
  }

  async getCensusSnapshot(portalElectionId: string, accessToken: string): Promise<CaCensusSnapshot | null> {
    try {
      const data = await this.get<CaAuditCensusResponse>(portalElectionId, 'audit/census', accessToken)
      return data.snapshot ?? null
    } catch (error) {
      if (error instanceof NotFoundError) {
        return null
      }
      throw error
    }
  }

  private async get<T>(portalElectionId: string, path: string, accessToken: string): Promise<T> {
    const url = `${env.CA_BASE_URL}/api/admin/elections/${encodeURIComponent(portalElectionId)}/${path}`
    const response = await fetch(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
    })

    let body: unknown = null
    try {
      body = await response.json()
    } catch {
      body = null
    }

    if (!response.ok) {
      const errorBody = (body && typeof body === 'object' ? body : null) as CaErrorBody | null
      const message = errorBody?.message ?? errorBody?.error ?? `CA audit request failed (${response.status})`
      if (response.status === 404) {
        throw new NotFoundError(message)
      }
      throw new BadRequestError(message)
    }

    return body as T
  }
}

export const caAuditClientService = new CaAuditClientService()

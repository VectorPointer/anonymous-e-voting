import { env } from '../../config/env.js'
import { BadRequestError } from '../../lib/errors.js'

export interface CensusUploadResult {
  inserted: number
  rows: number
  format: 'user;code'
}

export interface CensusFreezeCaResult {
  snapshotHash: string
  snapshotSignature: string
  commitmentCount: number
  commitments: string[]
}

interface CaErrorBody {
  message?: string
  error?: string
}

export class CaAdminClientService {
  async uploadElectionCensus(
    portalElectionId: string,
    maxVoters: number,
    csv: string,
    accessToken: string,
  ): Promise<CensusUploadResult> {
    const response = await this.postToCa(
      `/api/admin/elections/${encodeURIComponent(portalElectionId)}/census`,
      { csv, maxVoters },
      accessToken,
      'census upload',
    )

    let body: unknown = null
    try {
      body = await response.json()
    } catch {
      body = null
    }

    if (!response.ok) {
      const errorBody = (body && typeof body === 'object' ? body : null) as CaErrorBody | null
      throw new BadRequestError(errorBody?.message ?? errorBody?.error ?? `CA census upload failed (${response.status})`)
    }

    const parsed = body as Partial<CensusUploadResult> | null
    if (
      !parsed
      || typeof parsed.inserted !== 'number'
      || typeof parsed.rows !== 'number'
      || parsed.format !== 'user;code'
    ) {
      throw new BadRequestError('CA census upload returned an invalid response')
    }

    return {
      inserted: parsed.inserted,
      rows: parsed.rows,
      format: parsed.format,
    }
  }
  async freezeElectionCensus(
    portalElectionId: string,
    merkleTreeDepth: number,
    accessToken: string,
  ): Promise<CensusFreezeCaResult> {
    const response = await this.postToCa(
      `/api/admin/elections/${encodeURIComponent(portalElectionId)}/freeze-census`,
      { merkleTreeDepth },
      accessToken,
      'census freeze',
    )

    let body: unknown = null
    try {
      body = await response.json()
    } catch {
      body = null
    }

    if (!response.ok) {
      const errorBody = (body && typeof body === 'object' ? body : null) as CaErrorBody | null
      throw new BadRequestError(
        errorBody?.message ?? errorBody?.error ?? `CA census freeze failed (${response.status})`,
      )
    }

    const parsed = body as Partial<CensusFreezeCaResult> | null
    if (
      !parsed
      || typeof parsed.snapshotHash !== 'string'
      || typeof parsed.snapshotSignature !== 'string'
      || typeof parsed.commitmentCount !== 'number'
      || !Array.isArray(parsed.commitments)
    ) {
      throw new BadRequestError('CA census freeze returned an invalid response (missing snapshotHash, snapshotSignature, commitmentCount or commitments)')
    }

    return {
      snapshotHash: parsed.snapshotHash,
      snapshotSignature: parsed.snapshotSignature,
      commitmentCount: parsed.commitmentCount,
      commitments: parsed.commitments,
    }
  }

  private async postToCa(
    path: string,
    body: unknown,
    accessToken: string,
    operation: string,
  ): Promise<Response> {
    try {
      return await fetch(`${env.CA_BASE_URL}${path}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      })
    } catch (error) {
      const suffix = error instanceof Error && error.message ? `: ${error.message}` : ''
      throw new BadRequestError(`CA ${operation} is unavailable at ${env.CA_BASE_URL}${suffix}`)
    }
  }
}

export const caAdminClientService = new CaAdminClientService()

import { AbstractInternalClient } from '../../../Shared/internal-api/client.js'
import type { InternalClientConfig } from '../../../Shared/internal-api/client.js'
import { internalRoutes } from '../../../Shared/internal-api/routes.js'
import type { InternalElectionState } from '../../../Shared/internal-api/contracts.js'
import { InternalApiError } from '../../../Shared/internal-api/errors.js'
import { ISEGO_BACKEND_URL, INTERNAL_API_KEY } from '../config.js'
import type { Result } from '../types/result.js'

interface PlatformElectionSnapshot {
    state: string
    merkleRoot: string | null
    snapshotHash: string | null
}

class PlatformElectionClient extends AbstractInternalClient {
    constructor(config: InternalClientConfig) {
        super(config)
    }

    async fetchElectionState(portalElectionId: string): Promise<InternalElectionState | null> {
        return this.get<InternalElectionState>(internalRoutes.v1.electionState(portalElectionId))
    }
}

const client = new PlatformElectionClient({
    baseUrl: ISEGO_BACKEND_URL,
    apiKey: INTERNAL_API_KEY,
    callerService: 'ca',
})

export class PlatformElectionService {
    private lastKnownState = new Map<string, InternalElectionState>()

    async getElectionSnapshot(portalElectionId: string): Promise<Result<PlatformElectionSnapshot, string>> {
        try {
            const fresh = await client.fetchElectionState(portalElectionId)

            if (fresh === null) {
                // 304 Not Modified — serve from cache
                const cached = this.lastKnownState.get(portalElectionId)
                if (cached) {
                    return { ok: true, value: { state: cached.state, merkleRoot: cached.merkleRoot, snapshotHash: cached.snapshotHash } }
                }
                return { ok: false, error: 'ISEGO backend election lookup failed (cache miss on 304)' }
            }

            this.lastKnownState.set(portalElectionId, fresh)
            return {
                ok: true,
                value: {
                    state: fresh.state,
                    merkleRoot: fresh.merkleRoot,
                    snapshotHash: fresh.snapshotHash,
                },
            }
        } catch (err) {
            if (err instanceof InternalApiError && err.statusCode === 404) {
                return { ok: false, error: `ISEGO backend election lookup failed (${err.statusCode})` }
            }
            const message = err instanceof Error ? err.message : String(err)
            return { ok: false, error: `Unable to validate the election state against the ISEGO backend: ${message}` }
        }
    }

    async ensureRegistrationOpen(portalElectionId: string): Promise<Result<true, string>> {
        const snapshotResult = await this.getElectionSnapshot(portalElectionId)
        if (!snapshotResult.ok) {
            return snapshotResult
        }

        if (snapshotResult.value.state !== 'REGISTRATION') {
            return {
                ok: false,
                error: `Election is not accepting voter registration at this time (current state: ${snapshotResult.value.state})`,
            }
        }

        if (snapshotResult.value.merkleRoot || snapshotResult.value.snapshotHash) {
            return {
                ok: false,
                error: 'Election registration is already frozen and no longer accepts new commitments',
            }
        }

        return { ok: true, value: true }
    }
}

export const platformElectionService = new PlatformElectionService()

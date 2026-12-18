import { createPrivateKey, sign as signDetached } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { ElectionVoterCredentialRepository } from '../database.js'
import { ARTIFACTS_DIR, CA_SIGNING_PRIVATE_KEY } from '../config.js'
import { stableStringify, sha256Hex } from '../../../Shared/crypto/canonical-json.js'
import { buildFrozenCensusSnapshot, buildFrozenCensusArtifactParts } from '../../../Shared/crypto/protocol.js'
import type { Result } from '../types/result.js'

export interface FreezeCensusInput
{
    portalElectionId: string
    merkleTreeDepth: number
}

export interface FreezeCensusOutput
{
    snapshotHash: string
    snapshotSignature: string
    commitmentCount: number
    commitments: string[]
}

export class CensusFreezeService
{
    async freeze(input: FreezeCensusInput): Promise<Result<FreezeCensusOutput, string>>
    {
        const commitmentsResult = await ElectionVoterCredentialRepository.listCommitmentsForElection(input.portalElectionId)
        if (!commitmentsResult.ok)
        {
            return commitmentsResult
        }

        const commitments = commitmentsResult.value
        if (commitments.length === 0)
        {
            return { ok: false, error: 'No commitments registered for this election' }
        }

        let snapshot: ReturnType<typeof buildFrozenCensusSnapshot>
        try
        {
            snapshot = buildFrozenCensusSnapshot({
                portalElectionId: input.portalElectionId,
                merkleTreeDepth: input.merkleTreeDepth,
                commitments,
            })
        }
        catch (error)
        {
            return {
                ok: false,
                error: error instanceof Error ? error.message : 'Failed to build canonical snapshot',
            }
        }

        const snapshotJson = stableStringify(snapshot)
        const snapshotHash = sha256Hex(snapshotJson)

        const privateKey = createPrivateKey(CA_SIGNING_PRIVATE_KEY.replace(/\\n/g, '\n'))
        const signatureBytes = signDetached(null, Buffer.from(snapshotJson), privateKey)
        const snapshotSignature = `0x${Buffer.from(signatureBytes).toString('hex')}`

        const artifactParts = buildFrozenCensusArtifactParts(input.portalElectionId)
        const snapshotPath = path.join(ARTIFACTS_DIR, ...artifactParts)
        await mkdir(path.dirname(snapshotPath), { recursive: true })
        await writeFile(snapshotPath, snapshotJson, 'utf8')

        return {
            ok: true,
            value: {
                snapshotHash,
                snapshotSignature,
                commitmentCount: snapshot.commitmentCount,
                commitments: snapshot.commitments,
            },
        }
    }
}

export const censusFreezeService = new CensusFreezeService()

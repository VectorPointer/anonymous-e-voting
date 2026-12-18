import { readFile } from 'node:fs/promises'
import path from 'node:path'
import type { RequestHandler } from 'express'
import { ElectionVoterCredentialRepository } from '../database.js'
import { buildFrozenCensusArtifactParts } from '../../../Shared/crypto/protocol.js'
import { ARTIFACTS_DIR } from '../config.js'
import { logger } from '../logger.js'

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function parsePortalElectionId(raw: unknown): string | null
{
    if (typeof raw !== 'string')
    {
        return null
    }

    const trimmed = raw.trim()
    if (!UUID_REGEX.test(trimmed))
    {
        return null
    }

    return trimmed
}

export const auditRosterHandler: RequestHandler<{ portalElectionId: string }> = async (req, res) =>
{
    const portalElectionId = parsePortalElectionId(req.params.portalElectionId)
    if (!portalElectionId)
    {
        res.status(400).json({ message: 'Invalid portalElectionId' })
        return
    }

    const result = await ElectionVoterCredentialRepository.listRosterForElection(portalElectionId)
    if (!result.ok)
    {
        res.status(500).json({ message: result.error })
        return
    }

    res.json({ portalElectionId, roster: result.value })
}

export const auditRegistrationsHandler: RequestHandler<{ portalElectionId: string }> = async (req, res) =>
{
    const portalElectionId = parsePortalElectionId(req.params.portalElectionId)
    if (!portalElectionId)
    {
        res.status(400).json({ message: 'Invalid portalElectionId' })
        return
    }

    const [rosterResult, commitmentsResult] = await Promise.all([
        ElectionVoterCredentialRepository.listRosterForElection(portalElectionId),
        ElectionVoterCredentialRepository.listCommitmentsForElection(portalElectionId),
    ])

    if (!rosterResult.ok)
    {
        res.status(500).json({ message: rosterResult.error })
        return
    }

    if (!commitmentsResult.ok)
    {
        res.status(500).json({ message: commitmentsResult.error })
        return
    }

    res.json({
        portalElectionId,
        roster: rosterResult.value,
        commitments: commitmentsResult.value,
    })
}

export const auditCensusSnapshotHandler: RequestHandler<{ portalElectionId: string }> = async (req, res) =>
{
    const portalElectionId = parsePortalElectionId(req.params.portalElectionId)
    if (!portalElectionId)
    {
        res.status(400).json({ message: 'Invalid portalElectionId' })
        return
    }

    const artifactParts = buildFrozenCensusArtifactParts(portalElectionId)
    const snapshotPath = path.join(ARTIFACTS_DIR, ...artifactParts)

    let snapshotJson: string
    try
    {
        snapshotJson = await readFile(snapshotPath, 'utf8')
    }
    catch (error)
    {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT')
        {
            res.status(404).json({ message: 'Census snapshot not found. Census may not have been frozen yet.' })
            return
        }

        logger.error({ portalElectionId, err: error }, 'failed to read census snapshot')
        res.status(500).json({ message: 'Failed to read census snapshot' })
        return
    }

    try
    {
        const snapshot = JSON.parse(snapshotJson)
        res.json({ portalElectionId, snapshot })
    }
    catch (error)
    {
        logger.error({ portalElectionId, err: error }, 'failed to parse census snapshot')
        res.status(500).json({ message: 'Census snapshot is corrupted' })
    }
}

import type { RequestHandler } from 'express'
import { ElectionVoterCredentialRepository } from '../database.js'
import { isCensusConflictError } from '../errors.js'
import { parseCredentialCsv } from '../services/credential-csv.service.js'
import { censusFreezeService } from '../services/census-freeze.service.js'
import { logger } from '../logger.js'

export const uploadElectionCensusHandler: RequestHandler<{ portalElectionId: string }> = async (req, res) =>
{
    const portalElectionId = req.params.portalElectionId?.trim()
    const maxVoters = Number(req.body?.maxVoters)
    const csv = typeof req.body?.csv === 'string' ? req.body.csv : ''

    if (!portalElectionId || !Number.isInteger(maxVoters) || maxVoters < 1 || csv.trim().length === 0)
    {
        res.status(400).json({ message: 'Missing portalElectionId, maxVoters or csv' })
        return
    }

    const parsedCsv = await parseCredentialCsv(Buffer.from(csv, 'utf-8'))
    if (!parsedCsv.ok)
    {
        res.status(400).json({ message: parsedCsv.error, code: 'INVALID_CSV' })
        return
    }

    if (parsedCsv.value.rows > maxVoters)
    {
        res.status(400).json({
            message: `Census exceeds the configured Merkle capacity (${maxVoters} voters). Increase the Merkle tree depth before uploading this roster.`,
        })
        return
    }

    const result = await ElectionVoterCredentialRepository.replaceForElection(
        portalElectionId,
        parsedCsv.value.credentials,
    )
    if (!result.ok)
    {
        res.status(isCensusConflictError(result.error) ? 409 : 500).json({ message: result.error })
        return
    }

    logger.info({ portalElectionId, rows: result.value }, 'census uploaded')
    res.status(201).json({
        message: `Census replaced with ${result.value} credential rows.`,
        rows: parsedCsv.value.rows,
        format: parsedCsv.value.format,
        inserted: result.value,
    })
}

export const electionCommitmentStatsHandler: RequestHandler<{ portalElectionId: string }> = async (req, res) =>
{
    const portalElectionId = req.params.portalElectionId?.trim()
    if (!portalElectionId)
    {
        res.status(400).json({ message: 'Missing portalElectionId' })
        return
    }

    const result = await ElectionVoterCredentialRepository.countCommitmentsForElection(portalElectionId)
    if (!result.ok)
    {
        res.status(500).json({ message: result.error })
        return
    }

    res.json({ portalElectionId, commitmentCount: result.value })
}

export const freezeElectionCensusHandler: RequestHandler<{ portalElectionId: string }> = async (req, res) =>
{
    const portalElectionId = req.params.portalElectionId?.trim()
    const merkleTreeDepth = Number(req.body?.merkleTreeDepth)
    if (!portalElectionId || !Number.isInteger(merkleTreeDepth) || merkleTreeDepth < 1)
    {
        res.status(400).json({ message: 'Missing or invalid portalElectionId or merkleTreeDepth' })
        return
    }

    const result = await censusFreezeService.freeze({
        portalElectionId,
        merkleTreeDepth,
    })

    if (!result.ok)
    {
        const status = result.error.includes('No commitments') ? 400 : 500
        res.status(status).json({ message: result.error })
        return
    }

    logger.info({ portalElectionId, commitmentCount: result.value.commitmentCount, snapshotHash: result.value.snapshotHash }, 'census frozen')
    res.json({
        snapshotHash: result.value.snapshotHash,
        snapshotSignature: result.value.snapshotSignature,
        commitmentCount: result.value.commitmentCount,
        commitments: result.value.commitments,
    })
}

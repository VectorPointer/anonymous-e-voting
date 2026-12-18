import type { RequestHandler } from 'express'
import { verifyCaAdminToken } from '../services/admin-upload-auth.service.js'

export const requireCaAdminToken: RequestHandler<{ portalElectionId: string }> = (req, res, next) =>
{
    const authHeader = req.headers.authorization
    if (!authHeader || !authHeader.startsWith('Bearer '))
    {
        res.status(401).json({ message: 'Missing CA admin authorization token' })
        return
    }

    const token = authHeader.slice('Bearer '.length)
    const result = verifyCaAdminToken(token)
    if (!result.ok)
    {
        res.status(401).json({ message: result.error })
        return
    }

    if (result.value.portalElectionId !== req.params.portalElectionId)
    {
        res.status(403).json({ message: 'Upload token does not belong to this election' })
        return
    }

    next()
}

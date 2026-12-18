import type { RequestHandler } from 'express'
import {
    isDuplicateCommitmentError,
    isUserAlreadyRegisteredCommitmentError,
} from '../errors.js'
import { registrationService } from '../services/registration.service.js'
import { logger } from '../logger.js'

function isRegistrationWindowClosedError(message: string): boolean
{
    return message.startsWith('Election is not accepting voter registration')
}

function isPlatformValidationUnavailableError(message: string): boolean
{
    return message.startsWith('Unable to validate the election state against the ISEGO backend')
}

export const requestRegistrationAccessHandler: RequestHandler<{ portalElectionId: string }> = async (req, res) =>
{
    const portalElectionId = req.params.portalElectionId?.trim()
    const user = typeof req.body?.user === 'string' ? req.body.user : ''
    const code = typeof req.body?.code === 'string' ? req.body.code : ''

    if (!portalElectionId || !user || !code)
    {
        res.status(400).json({ message: 'Missing portalElectionId, user or code' })
        return
    }

    const result = await registrationService.requestAccess({ portalElectionId, user, code })
    if (!result.ok)
    {
        const status = isUserAlreadyRegisteredCommitmentError(result.error)
            ? 409
            : isRegistrationWindowClosedError(result.error)
                ? 409
                : isPlatformValidationUnavailableError(result.error)
                    ? 503
                    : 401
        logger.warn({ portalElectionId, status, error: result.error }, 'registration-access denied')
        res.status(status).json({ message: result.error })
        return
    }

    logger.info({ portalElectionId }, 'registration-access token issued')
    res.status(200).json(result.value)
}

export const registerCommitmentHandler: RequestHandler<{ portalElectionId: string }> = async (req, res) =>
{
    const portalElectionId = req.params.portalElectionId?.trim()
    const commitment = typeof req.body?.commitment === 'string' ? req.body.commitment : ''
    const registrationToken = typeof req.body?.registrationToken === 'string' ? req.body.registrationToken : ''

    if (!portalElectionId || !commitment || !registrationToken)
    {
        res.status(400).json({ message: 'Missing portalElectionId, commitment or registrationToken' })
        return
    }

    const result = await registrationService.registerCommitment({
        portalElectionId,
        commitment,
        registrationToken,
    })
    if (!result.ok)
    {
        const status = isUserAlreadyRegisteredCommitmentError(result.error) || isDuplicateCommitmentError(result.error)
            ? 409
            : isRegistrationWindowClosedError(result.error)
                ? 409
                : isPlatformValidationUnavailableError(result.error)
                    ? 503
            : 400
        logger.warn({ portalElectionId, status, error: result.error }, 'commitment registration denied')
        res.status(status).json({ message: result.error })
        return
    }

    logger.info({ portalElectionId, commitment: result.value.commitment }, 'commitment registered')
    res.status(201).json(result.value)
}

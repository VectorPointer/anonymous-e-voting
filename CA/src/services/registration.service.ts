import { createPrivateKey, sign as signDetached } from 'node:crypto'
import jwt from 'jsonwebtoken';
import { ElectionVoterCredentialRepository } from '../database.js';
import { CA_SIGNING_PRIVATE_KEY, JWT_SECRET, REGISTRATION_TOKEN_EXPIRES_IN } from '../config.js';
import { USER_ALREADY_REGISTERED_COMMITMENT_ERROR } from '../errors.js';
import { platformElectionService } from './platform-election.service.js';
import { stableStringify } from '../../../Shared/crypto/canonical-json.js';
import { deriveProtocolElectionId, normalizeFieldHex32 } from '../../../Shared/crypto/hex.js';
import type { Result } from '../types/result.js';
import type { RegistrationAccessTokenPayload } from '../types/registration.js';

function parseDurationToMs(value: string): number | null
{
    const trimmed = value.trim();
    const match = trimmed.match(/^(\d+)(ms|s|m|h|d)?$/i);
    if (!match)
    {
        return null;
    }

    const amount = Number(match[1]);
    const unit = (match[2] ?? 'ms').toLowerCase();
    const multiplierByUnit: Record<string, number> = {
        ms: 1,
        s: 1000,
        m: 60 * 1000,
        h: 60 * 60 * 1000,
        d: 24 * 60 * 60 * 1000,
    };

    return amount * multiplierByUnit[unit];
}

const REGISTRATION_TOKEN_TTL_MS = parseDurationToMs(REGISTRATION_TOKEN_EXPIRES_IN) ?? 10 * 60 * 1000;

function bytesToHex(bytes: Uint8Array): string
{
    return `0x${Buffer.from(bytes).toString('hex')}`;
}

function signRegistrationReceipt(payload: { protocolElectionId: string; commitment: string; acceptedAt: string }): string
{
    const privateKey = createPrivateKey(CA_SIGNING_PRIVATE_KEY.replace(/\\n/g, '\n'));
    return bytesToHex(signDetached(null, Buffer.from(stableStringify(payload)), privateKey));
}

function verifyRegistrationAccessToken(token: string): Result<RegistrationAccessTokenPayload, string>
{
    try
    {
        const decoded = jwt.verify(token, JWT_SECRET) as jwt.JwtPayload & RegistrationAccessTokenPayload;

        if (
            decoded.purpose !== 'election-registration'
            || typeof decoded.portalElectionId !== 'string'
            || typeof decoded.userId !== 'string'
        )
        {
            return { ok: false, error: 'Invalid registration token' };
        }

        return {
            ok: true,
            value: {
                purpose: decoded.purpose,
                portalElectionId: decoded.portalElectionId,
                userId: decoded.userId,
            },
        };
    }
    catch
    {
        return { ok: false, error: 'Invalid or expired registration token' };
    }
}

export class RegistrationService
{
    async requestAccess(
        {
            portalElectionId,
            user,
            code,
        }: {
            portalElectionId: string;
            user: string;
            code: string;
        },
    ): Promise<Result<{ registrationToken: string; registrationTokenExpiresAt: string }, string>>
    {
        if (!portalElectionId || !user || !code)
        {
            return { ok: false, error: 'Missing portalElectionId, user or code' };
        }

        const electionStateResult = await platformElectionService.ensureRegistrationOpen(portalElectionId);
        if (!electionStateResult.ok)
        {
            return electionStateResult;
        }

        const credentialResult = await ElectionVoterCredentialRepository.verifyForElection({
            portalElectionId,
            user,
            code,
        });
        if (!credentialResult.ok)
        {
            return credentialResult;
        }

        if (credentialResult.value.used)
        {
            return { ok: false, error: USER_ALREADY_REGISTERED_COMMITMENT_ERROR };
        }

        const payload: RegistrationAccessTokenPayload = {
            purpose: 'election-registration',
            portalElectionId,
            userId: credentialResult.value.userId,
        };

        const registrationToken = jwt.sign(payload, JWT_SECRET, {
            expiresIn: REGISTRATION_TOKEN_EXPIRES_IN as jwt.SignOptions['expiresIn'],
        });

        return {
            ok: true,
            value: {
                registrationToken,
                registrationTokenExpiresAt: new Date(Date.now() + REGISTRATION_TOKEN_TTL_MS).toISOString(),
            },
        };
    }

    async registerCommitment(
        {
            portalElectionId,
            commitment,
            registrationToken,
        }: {
            portalElectionId: string;
            commitment: string;
            registrationToken: string;
        },
    ): Promise<Result<{ commitment: string; acceptedAt: string; signature: string }, string>>
    {
        if (!portalElectionId || !commitment || !registrationToken)
        {
            return { ok: false, error: 'Missing portalElectionId, commitment or registrationToken' };
        }

        const tokenResult = verifyRegistrationAccessToken(registrationToken);
        if (!tokenResult.ok)
        {
            return tokenResult;
        }

        if (tokenResult.value.portalElectionId !== portalElectionId)
        {
            return { ok: false, error: 'Registration token does not belong to this election' };
        }

        const electionStateResult = await platformElectionService.ensureRegistrationOpen(portalElectionId);
        if (!electionStateResult.ok)
        {
            return electionStateResult;
        }

        let normalizedCommitment: string;
        try
        {
            normalizedCommitment = normalizeFieldHex32(commitment, 'commitment');
        }
        catch (error)
        {
            return {
                ok: false,
                error: error instanceof Error ? error.message : 'Commitment must be a 32-byte hex value',
            };
        }

        const persistenceResult = await ElectionVoterCredentialRepository.markUsedForElectionUser({
            portalElectionId,
            userId: tokenResult.value.userId,
            commitment: normalizedCommitment,
        });
        if (!persistenceResult.ok)
        {
            return { ok: false, error: persistenceResult.error };
        }

        const protocolElectionId = deriveProtocolElectionId(portalElectionId);
        const acceptedAt = persistenceResult.value;
        const signature = signRegistrationReceipt({
            protocolElectionId,
            commitment: normalizedCommitment,
            acceptedAt,
        });

        return {
            ok: true,
            value: {
                commitment: normalizedCommitment,
                acceptedAt,
                signature,
            },
        };
    }
}

export const registrationService = new RegistrationService();

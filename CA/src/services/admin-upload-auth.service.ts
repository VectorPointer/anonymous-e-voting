import jwt from 'jsonwebtoken';
import {
    CA_UPLOAD_JWT_AUDIENCE,
    CA_UPLOAD_JWT_ISSUER,
    CA_UPLOAD_JWT_SECRET,
} from '../config.js';
import type { Result } from '../types/result.js';
import type { CaCensusUploadTokenPayload } from '../types/registration.js';

export function verifyCaAdminToken(token: string): Result<CaCensusUploadTokenPayload, string>
{
    try
    {
        const decoded = jwt.verify(token, CA_UPLOAD_JWT_SECRET, {
            issuer: CA_UPLOAD_JWT_ISSUER,
            audience: CA_UPLOAD_JWT_AUDIENCE,
        }) as jwt.JwtPayload & CaCensusUploadTokenPayload;

        if (
            decoded.purpose !== 'ca-census-upload'
            || typeof decoded.portalElectionId !== 'string'
            || typeof decoded.userId !== 'string'
            || typeof decoded.email !== 'string'
        )
        {
            return { ok: false, error: 'Invalid CA admin token' };
        }

        return {
            ok: true,
            value: {
                purpose: decoded.purpose,
                portalElectionId: decoded.portalElectionId,
                userId: decoded.userId,
                email: decoded.email,
            },
        };
    }
    catch
    {
        return { ok: false, error: 'Invalid or expired CA admin token' };
    }
}

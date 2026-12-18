import crypto from 'crypto'
import bcrypt from 'bcrypt'
import { SALT_ROUNDS } from '../config.js'
import { pool } from '../db/pool.js'
import {
    buildUsedUserCodeChangeError,
    buildUsedUserRemovalError,
    DUPLICATE_ELECTION_COMMITMENT_ERROR,
    INVALID_ELECTION_CREDENTIALS_ERROR,
    USER_ALREADY_REGISTERED_COMMITMENT_ERROR,
} from '../errors.js'
import { err, ok, type Result } from '../types/result.js'
import type { ElectionCredentialSeed } from '../services/credential-csv.service.js'

type ElectionCredentialRecord = {
    user_id: string
    code_hash: string
    used: boolean
}

function normalizeElectionCredentialUser(user: string): string
{
    return user.trim().toLowerCase()
}

function validateElectionCredentialUser(user: string): Result<true, string>
{
    if (typeof user !== 'string')
    {
        return err('user must be a string')
    }

    if (user.trim().length === 0)
    {
        return err('user is required')
    }

    return ok(true)
}

function validateElectionCredentialCode(code: string): Result<true, string>
{
    if (typeof code !== 'string')
    {
        return err('code must be a string')
    }

    if (code.length < 6)
    {
        return err('code must be at least 6 characters long')
    }

    return ok(true)
}

function errorMessage(error: unknown, fallback: string): string
{
    if (error instanceof Error && error.message.trim().length > 0)
    {
        return error.message
    }

    return fallback
}

export class ElectionCensusRepository
{
    static async verifyForElection(
        {
            portalElectionId,
            user,
            code,
        }: {
            portalElectionId: string
            user: string
            code: string
        },
    ): Promise<Result<{ userId: string; used: boolean }, string>>
    {
        const userValidation = validateElectionCredentialUser(user)
        if (!userValidation.ok)
        {
            return userValidation
        }

        const codeValidation = validateElectionCredentialCode(code)
        if (!codeValidation.ok)
        {
            return codeValidation
        }

        const normalizedUser = normalizeElectionCredentialUser(user)
        const credentialResult = await pool.query<ElectionCredentialRecord>(
            'SELECT user_id, code_hash, used FROM election_voter_credentials WHERE portal_election_id = $1 AND user_id = $2',
            [portalElectionId, normalizedUser],
        )

        if (credentialResult.rowCount === 0)
        {
            return err(INVALID_ELECTION_CREDENTIALS_ERROR)
        }

        const row = credentialResult.rows[0]
        const isValidCode = await bcrypt.compare(code, row.code_hash)
        if (!isValidCode)
        {
            return err(INVALID_ELECTION_CREDENTIALS_ERROR)
        }

        return ok({
            userId: row.user_id,
            used: row.used,
        })
    }

    static async replaceForElection(
        portalElectionId: string,
        credentials: ElectionCredentialSeed[],
    ): Promise<Result<number, string>>
    {
        const client = await pool.connect()

        try
        {
            await client.query('BEGIN')
            const existingRowsResult = await client.query<ElectionCredentialRecord>(
                `
                    SELECT user_id, code_hash, used
                    FROM election_voter_credentials
                    WHERE portal_election_id = $1
                    FOR UPDATE
                `,
                [portalElectionId],
            )

            const incomingCredentials = new Map<string, ElectionCredentialSeed>()
            for (const credential of credentials)
            {
                const normalizedUser = normalizeElectionCredentialUser(credential.user)
                incomingCredentials.set(normalizedUser, credential)
            }

            const lockedUsers = new Set<string>()

            for (const row of existingRowsResult.rows)
            {
                if (!row.used)
                {
                    continue
                }

                const incomingCredential = incomingCredentials.get(row.user_id)
                if (!incomingCredential)
                {
                    await client.query('ROLLBACK')
                    return err(buildUsedUserRemovalError(row.user_id))
                }

                const sameCode = await bcrypt.compare(incomingCredential.code, row.code_hash)
                if (!sameCode)
                {
                    await client.query('ROLLBACK')
                    return err(buildUsedUserCodeChangeError(row.user_id))
                }

                lockedUsers.add(row.user_id)
            }

            await client.query(
                'DELETE FROM election_voter_credentials WHERE portal_election_id = $1 AND used = FALSE',
                [portalElectionId],
            )

            for (const credential of credentials)
            {
                const normalizedUser = normalizeElectionCredentialUser(credential.user)
                if (lockedUsers.has(normalizedUser))
                {
                    continue
                }

                const id = crypto.randomUUID()
                const codeHash = await bcrypt.hash(credential.code, SALT_ROUNDS)

                await client.query(
                    `
                        INSERT INTO election_voter_credentials (id, portal_election_id, user_id, code_hash, used)
                        VALUES ($1, $2, $3, $4, FALSE)
                    `,
                    [id, portalElectionId, normalizedUser, codeHash],
                )
            }

            await client.query('COMMIT')
            return ok(credentials.length)
        }
        catch (error)
        {
            await client.query('ROLLBACK')
            return err(`Failed to replace election census: ${errorMessage(error, 'Unknown error')}`)
        }
        finally
        {
            client.release()
        }
    }

    static async markUsedForElectionUser(
        {
            portalElectionId,
            userId,
            commitment,
        }: {
            portalElectionId: string
            userId: string
            commitment: string
        },
    ): Promise<Result<string, string>>
    {
        const client = await pool.connect()

        try
        {
            await client.query('BEGIN')

            const credentialResult = await client.query<ElectionCredentialRecord>(
                `
                    SELECT user_id, code_hash, used
                    FROM election_voter_credentials
                    WHERE portal_election_id = $1 AND user_id = $2
                    FOR UPDATE
                `,
                [portalElectionId, userId],
            )

            if (credentialResult.rowCount === 0)
            {
                await client.query('ROLLBACK')
                return err(INVALID_ELECTION_CREDENTIALS_ERROR)
            }

            const credential = credentialResult.rows[0]
            if (credential.used)
            {
                await client.query('ROLLBACK')
                return err(USER_ALREADY_REGISTERED_COMMITMENT_ERROR)
            }

            const duplicateCommitment = await client.query(
                'SELECT 1 FROM commitments WHERE portal_election_id = $1 AND commitment = $2',
                [portalElectionId, commitment],
            )

            if ((duplicateCommitment.rowCount ?? 0) > 0)
            {
                await client.query('ROLLBACK')
                return err(DUPLICATE_ELECTION_COMMITMENT_ERROR)
            }

            const id = crypto.randomUUID()
            // `acceptedAt` is derived in-memory for the signed receipt only; it
            // is never persisted, so auditors cannot later correlate it with
            // used/user rows to deanonymise the voter -> commitment mapping.
            const acceptedAt = new Date().toISOString()
            await client.query(
                'INSERT INTO commitments (id, portal_election_id, commitment) VALUES ($1, $2, $3)',
                [id, portalElectionId, commitment],
            )

            await client.query(
                `
                    UPDATE election_voter_credentials
                    SET used = TRUE
                    WHERE portal_election_id = $1 AND user_id = $2
                `,
                [portalElectionId, userId],
            )

            await client.query('COMMIT')
            return ok(acceptedAt)
        }
        catch (error)
        {
            await client.query('ROLLBACK')
            if ((error as { code?: string } | undefined)?.code === '23505')
            {
                return err(DUPLICATE_ELECTION_COMMITMENT_ERROR)
            }

            return err(`Failed to register the commitment: ${errorMessage(error, 'Unknown error')}`)
        }
        finally
        {
            client.release()
        }
    }

    static async listCommitmentsForElection(portalElectionId: string): Promise<Result<string[], string>>
    {
        try
        {
            const result = await pool.query<{ commitment: string }>(
                'SELECT commitment FROM commitments WHERE portal_election_id = $1 ORDER BY commitment ASC',
                [portalElectionId],
            )
            return ok(result.rows.map((row: { commitment: string }) => row.commitment))
        }
        catch (error)
        {
            return err(`Failed to load election commitments: ${errorMessage(error, 'Unknown error')}`)
        }
    }

    static async countCommitmentsForElection(portalElectionId: string): Promise<Result<number, string>>
    {
        try
        {
            const result = await pool.query<{ count: string }>(
                'SELECT COUNT(*)::text AS count FROM commitments WHERE portal_election_id = $1',
                [portalElectionId],
            )
            return ok(Number(result.rows[0]?.count ?? '0'))
        }
        catch (error)
        {
            return err(`Failed to count election commitments: ${errorMessage(error, 'Unknown error')}`)
        }
    }

    static async listRosterForElection(
        portalElectionId: string,
    ): Promise<Result<Array<{ userId: string; used: boolean }>, string>>
    {
        try
        {
            const result = await pool.query<{ user_id: string; used: boolean }>(
                'SELECT user_id, used FROM election_voter_credentials WHERE portal_election_id = $1 ORDER BY user_id ASC',
                [portalElectionId],
            )
            return ok(result.rows.map((row: { user_id: string; used: boolean }) => ({
                userId: row.user_id,
                used: row.used,
            })))
        }
        catch (error)
        {
            return err(`Failed to load election roster: ${errorMessage(error, 'Unknown error')}`)
        }
    }
}

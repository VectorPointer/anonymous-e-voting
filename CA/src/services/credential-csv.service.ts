import * as csv from 'fast-csv';
import type { Result } from '../types/result.js';

export interface ElectionCredentialSeed
{
    user: string;
    code: string;
}

type CsvFormat = 'user;code';

interface ParsedCredentialCsv
{
    credentials: ElectionCredentialSeed[];
    format: CsvFormat;
    rows: number;
}

function normalizeCell(value: unknown): string
{
    return typeof value === 'string' ? value.trim() : '';
}

function buildValidationError(errors: string[]): string
{
    if (errors.length === 0)
    {
        return 'CSV validation failed.';
    }

    const preview = errors.slice(0, 5).join(' ');
    const suffix = errors.length > 5 ? ` ${errors.length - 5} more issue(s) found.` : '';
    return `CSV validation failed. ${preview}${suffix}`;
}

export async function parseCredentialCsv(buffer: Buffer): Promise<Result<ParsedCredentialCsv, string>>
{
    return await new Promise((resolve) =>
    {
        const csvText = buffer.toString('utf-8');
        const credentials: ElectionCredentialSeed[] = [];
        const validationErrors: string[] = [];
        const seenUsers = new Set<string>();
        let rowNumber = 0;

        csv.parseString(csvText, {
            headers: false,
            delimiter: ';',
            ignoreEmpty: true,
            trim: true,
        })
            .on('data', (row: string[]) =>
            {
                rowNumber += 1;

                if (!Array.isArray(row) || row.length !== 2)
                {
                    validationErrors.push(`Row ${rowNumber}: expected exactly two values separated by ";".`);
                    return;
                }

                const rawUser = normalizeCell(row[0]);
                const rawCode = normalizeCell(row[1]);
                const normalizedUser = rawUser.toLowerCase();

                if (!rawUser)
                {
                    validationErrors.push(`Row ${rowNumber}: missing user.`);
                    return;
                }

                if (!rawCode)
                {
                    validationErrors.push(`Row ${rowNumber}: missing code.`);
                    return;
                }

                if (rawCode.length < 6)
                {
                    validationErrors.push(`Row ${rowNumber}: code must contain at least 6 characters.`);
                    return;
                }

                if (seenUsers.has(normalizedUser))
                {
                    validationErrors.push(`Row ${rowNumber}: duplicate user "${rawUser}".`);
                    return;
                }

                seenUsers.add(normalizedUser);
                credentials.push({
                    user: rawUser,
                    code: rawCode,
                });
            })
            .on('end', () =>
            {
                if (validationErrors.length > 0)
                {
                    resolve({ ok: false, error: buildValidationError(validationErrors) });
                    return;
                }

                if (credentials.length === 0)
                {
                    resolve({ ok: false, error: 'CSV validation failed. No credential rows were found.' });
                    return;
                }

                resolve({
                    ok: true,
                    value: {
                        credentials,
                        format: 'user;code',
                        rows: credentials.length,
                    },
                });
            })
            .on('error', (error) =>
            {
                resolve({ ok: false, error: `CSV parsing failed: ${error.message}` });
            });
    });
}

import 'dotenv/config'
import path from 'node:path'

function requireString(name: string, minLength = 1): string
{
    const value = process.env[name]?.trim()
    if (!value || value.length < minLength)
    {
        throw new Error(`Missing or invalid environment variable: ${name}`)
    }
    return value
}

function parsePositiveInt(name: string, fallback?: number): number
{
    const raw = process.env[name]?.trim()
    if (!raw)
    {
        if (fallback !== undefined)
        {
            return fallback
        }
        throw new Error(`Missing environment variable: ${name}`)
    }

    const parsed = Number(raw)
    if (!Number.isInteger(parsed) || parsed < 1)
    {
        throw new Error(`Invalid positive integer environment variable: ${name}`)
    }

    return parsed
}

function parseDuration(name: string, fallback: string): string
{
    const value = process.env[name]?.trim() ?? fallback
    if (!/^[0-9]+(ms|s|m|h|d)$/i.test(value))
    {
        throw new Error(`Invalid duration environment variable: ${name}`)
    }

    return value
}

function parseCorsOrigins(name: string, fallback: string): string[]
{
    const value = process.env[name]?.trim() ?? fallback
    const origins = value
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean)

    if (origins.length === 0)
    {
        throw new Error(`Invalid CORS origin configuration: ${name}`)
    }

    return origins
}

export const PORT = parsePositiveInt('PORT', 4000)
export const SALT_ROUNDS = parsePositiveInt('SALT_ROUNDS', 10)
export const CENSUS_MAX_SIZE_BYTES = parsePositiveInt('CENSUS_MAX_SIZE_BYTES', 10 * 1024 * 1024)
export const JWT_SECRET = requireString('JWT_SECRET', 16)
export const JWT_EXPIRES_IN = parseDuration('JWT_EXPIRES_IN', '1h')
export const REGISTRATION_TOKEN_EXPIRES_IN = parseDuration('REGISTRATION_TOKEN_EXPIRES_IN', '10m')
export const CA_UPLOAD_JWT_SECRET = requireString('CA_UPLOAD_JWT_SECRET', 16)
export const CA_UPLOAD_JWT_ISSUER = process.env.CA_UPLOAD_JWT_ISSUER?.trim() || 'isego-backend'
export const CA_UPLOAD_JWT_AUDIENCE = process.env.CA_UPLOAD_JWT_AUDIENCE?.trim() || 'isego-ca'
export const CA_SIGNING_PRIVATE_KEY = requireString('CA_SIGNING_PRIVATE_KEY', 16)
export const ISEGO_BACKEND_URL = (process.env.ISEGO_BACKEND_URL?.trim() || 'http://localhost:3000').replace(/\/$/, '')
export const INTERNAL_API_KEY = requireString('INTERNAL_API_KEY', 32)
export const DATABASE_URL = requireString('DATABASE_URL')
export const CORS_ALLOWED_ORIGINS = parseCorsOrigins('CORS_ORIGIN', 'http://localhost:5173')
export const ARTIFACTS_DIR = process.env.ARTIFACTS_DIR?.trim() || path.join(process.cwd(), 'public-artifacts')

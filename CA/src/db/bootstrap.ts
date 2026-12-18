import { pool } from './pool.js'

// Schema rationale: neither per-row timestamps on commitments nor per-row
// `used_at` on credentials are safe to retain - the two tables are written in
// the same transaction, so any stored timestamp (or insertion order) can be
// joined back to deanonymise the voter -> commitment mapping.
const ELECTION_VOTER_CREDENTIALS_TABLE_SQL = `
    CREATE TABLE IF NOT EXISTS election_voter_credentials (
        id UUID PRIMARY KEY,
        portal_election_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        code_hash TEXT NOT NULL,
        used BOOLEAN NOT NULL DEFAULT FALSE,
        UNIQUE (portal_election_id, user_id)
    );
`

const COMMITMENTS_TABLE_SQL = `
    CREATE TABLE IF NOT EXISTS commitments (
        id UUID PRIMARY KEY,
        portal_election_id TEXT NOT NULL,
        commitment TEXT NOT NULL,
        CONSTRAINT uq_commitments_portal_election_commitment UNIQUE (portal_election_id, commitment)
    );
`

export async function initializeDatabase(): Promise<void>
{
    await pool.query(ELECTION_VOTER_CREDENTIALS_TABLE_SQL)
    await pool.query(COMMITMENTS_TABLE_SQL)
}

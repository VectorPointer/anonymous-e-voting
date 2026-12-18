import type { Pool } from 'pg'

export async function initializeRelayerSchema(pool: Pool): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS relayer_chain_lifecycle (
      chain_ref TEXT PRIMARY KEY,
      paused BOOLEAN NOT NULL DEFAULT FALSE,
      reason TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS relayer_nonce_state (
      chain_ref TEXT NOT NULL,
      chain_id BIGINT NOT NULL,
      signer_address TEXT NOT NULL,
      next_nonce BIGINT NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (chain_ref, chain_id, signer_address),
      CONSTRAINT relayer_nonce_state_next_nonce_check CHECK (next_nonce >= 0)
    )
  `)

  await pool.query(`
    CREATE TABLE IF NOT EXISTS vote_intents (
      id UUID PRIMARY KEY,
      relayer_tx_id TEXT NOT NULL,
      portal_election_id TEXT NOT NULL,
      chain_ref TEXT NOT NULL,
      chain_id BIGINT NOT NULL,
      election_address TEXT NOT NULL,
      nullifier TEXT NOT NULL,
      payload JSONB NOT NULL,
      status TEXT NOT NULL,
      tx_hash TEXT,
      raw_transaction TEXT,
      nonce BIGINT,
      signer_address TEXT,
      accepted_at TIMESTAMPTZ NOT NULL,
      valid_until TIMESTAMPTZ,
      block_number BIGINT,
      error TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT vote_intents_status_check
        CHECK (status IN ('queued', 'broadcasting', 'pending_confirmation', 'confirmed', 'reverted'))
    )
  `)

  await pool.query(`
    DO $$
    BEGIN
      IF EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_name = 'vote_intents'
          AND column_name = 'protocol_election_id'
      ) AND NOT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_name = 'vote_intents'
          AND column_name = 'portal_election_id'
      ) THEN
        ALTER TABLE vote_intents RENAME COLUMN protocol_election_id TO portal_election_id;
      END IF;
    END
    $$;
  `)

  await pool.query(`
    DO $$
    BEGIN
      IF EXISTS (
        SELECT 1
        FROM pg_indexes
        WHERE schemaname = current_schema()
          AND indexname = 'vote_intents_protocol_election_nullifier_idx'
      ) AND NOT EXISTS (
        SELECT 1
        FROM pg_indexes
        WHERE schemaname = current_schema()
          AND indexname = 'vote_intents_portal_election_nullifier_idx'
      ) THEN
        ALTER INDEX vote_intents_protocol_election_nullifier_idx
        RENAME TO vote_intents_portal_election_nullifier_idx;
      END IF;
    END
    $$;
  `)

  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS vote_intents_portal_election_nullifier_idx
    ON vote_intents (portal_election_id, nullifier)
  `)

  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS vote_intents_relayer_tx_id_idx
    ON vote_intents (relayer_tx_id)
  `)

  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS vote_intents_chain_tx_hash_idx
    ON vote_intents (chain_ref, tx_hash)
    WHERE tx_hash IS NOT NULL
  `)

  await pool.query(`
    CREATE INDEX IF NOT EXISTS vote_intents_chain_polling_idx
    ON vote_intents (chain_ref, status, created_at)
  `)

  await pool.query(`
    CREATE INDEX IF NOT EXISTS vote_intents_chain_recovery_idx
    ON vote_intents (chain_ref, status, updated_at)
  `)

  await pool.query(`
    CREATE INDEX IF NOT EXISTS vote_intents_nonce_scope_idx
    ON vote_intents (chain_ref, chain_id, signer_address, nonce)
    WHERE nonce IS NOT NULL
  `)
}

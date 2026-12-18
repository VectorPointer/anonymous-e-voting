import { pgTable, uuid, varchar, timestamp, jsonb, integer, index } from 'drizzle-orm/pg-core'
import type { ElectionCryptoArtifactsConfig, OnChainElectionState, VoterAccessConfig } from '../../types/index.js'

export const elections = pgTable('elections', {
  id: uuid('id').defaultRandom().primaryKey(),

  // Basic information
  title: varchar('title', { length: 500 }).notNull(),
  description: varchar('description', { length: 2000 }),
  options: jsonb('options').notNull().$type<string[]>(),

  // Temporal
  openTime: timestamp('open_time').notNull(),
  closeTime: timestamp('close_time').notNull(),

  // State machine: SETUP -> REGISTRATION -> VOTING -> TALLYING -> CLOSED
  state: varchar('state', { length: 50 }).notNull().default('SETUP'),

  // Tier and payment
  tier: varchar('tier', { length: 50 }).notNull().default('free'),
  paymentStatus: varchar('payment_status', { length: 50 }), // null | pending | completed | failed
  paymentId: varchar('payment_id', { length: 255 }),
  upgradedAt: timestamp('upgraded_at'),

  // Custom tier configuration (null for free tier)
  trusteesConfig: jsonb('trustees_config'),
  artifactsConfig: jsonb('artifacts_config').$type<ElectionCryptoArtifactsConfig>(),
  onChainState: jsonb('on_chain_state').$type<OnChainElectionState>(),
  voterAccessConfig: jsonb('voter_access_config').$type<VoterAccessConfig>(),

  // Census freeze artifacts (canonical §3.5). merkleRoot and snapshotHash are
  // recomputed locally from the CA's commitment list and cross-checked against
  // the CA's reported values before being persisted. snapshotSignature is the
  // CA's detached signature over the canonical snapshot JSON; auditors use it
  // to prove the CA actually published the frozen census they saw on-chain.
  merkleRoot: varchar('merkle_root', { length: 66 }),
  snapshotHash: varchar('snapshot_hash', { length: 66 }),
  snapshotSignature: varchar('snapshot_signature', { length: 256 }),

  // Counters (updated via external events)
  rosterCount: integer('roster_count').default(0).notNull(),
  registeredVotersCount: integer('registered_voters_count').default(0).notNull(),
  votesCount: integer('votes_count').default(0).notNull(),

  // Results (only available when state = CLOSED)
  results: jsonb('results').$type<Record<string, number>>(),

  archivedAt: timestamp('archived_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => [
  index('idx_elections_state').on(table.state),
  index('idx_elections_tier').on(table.tier),
  index('idx_elections_archived_at').on(table.archivedAt),
])

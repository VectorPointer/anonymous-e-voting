import { pgTable, uuid, varchar, timestamp, boolean, unique, index } from 'drizzle-orm/pg-core'
import { users } from './users.js'
import { elections } from './elections.js'

export const userElectionRoles = pgTable('user_election_roles', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  portalElectionId: uuid('portal_election_id').notNull().references(() => elections.id, { onDelete: 'cascade' }),

  // ADMIN | VOTER | AUDITOR
  role: varchar('role', { length: 50 }).notNull(),

  // VOTER metadata (optional — only if voter has Isego account and links participation)
  hasVoted: boolean('has_voted').default(false),
  votedAt: timestamp('voted_at'),
  voteReceiptHash: varchar('vote_receipt_hash', { length: 66 }),

  // ADMIN metadata
  isCreator: boolean('is_creator').default(false),

  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => [
  unique('uq_user_election_role').on(table.userId, table.portalElectionId, table.role),
  index('idx_user_roles_user').on(table.userId),
  index('idx_user_roles_portal_election').on(table.portalElectionId),
  index('idx_user_roles_role').on(table.role),
])

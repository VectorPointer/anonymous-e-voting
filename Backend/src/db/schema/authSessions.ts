import { pgTable, uuid, varchar, timestamp, index } from 'drizzle-orm/pg-core'
import { users } from './users.js'

export const authSessions = pgTable('auth_sessions', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),

  provider: varchar('provider', { length: 50 }).notNull().default('password'),

  refreshTokenHash: varchar('refresh_token_hash', { length: 255 }).notNull(),

  expiresAt: timestamp('expires_at').notNull(),
  revokedAt: timestamp('revoked_at'),
  lastUsedAt: timestamp('last_used_at').defaultNow().notNull(),

  ip: varchar('ip', { length: 45 }),
  userAgent: varchar('user_agent', { length: 512 }),

  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => [
  index('idx_auth_sessions_user').on(table.userId),
  index('idx_auth_sessions_expires').on(table.expiresAt),
])

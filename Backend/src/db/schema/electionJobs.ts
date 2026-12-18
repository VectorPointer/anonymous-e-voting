import { sql } from 'drizzle-orm'
import {
  pgTable,
  uuid,
  varchar,
  timestamp,
  jsonb,
  integer,
  bigserial,
  text,
  index,
  uniqueIndex,
} from 'drizzle-orm/pg-core'
import { elections } from './elections.js'
import { users } from './users.js'

export type JobKind = 'DEPLOY_CONTRACT' | 'PUBLISH_TALLY'
export type JobStatus = 'PENDING' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED'
export type JobLogStream = 'stdout' | 'stderr' | 'meta'

export const electionJobs = pgTable('election_jobs', {
  id: uuid('id').defaultRandom().primaryKey(),
  portalElectionId: uuid('portal_election_id').notNull().references(() => elections.id, { onDelete: 'cascade' }),
  kind: varchar('kind', { length: 32 }).notNull().$type<JobKind>(),
  status: varchar('status', { length: 16 }).notNull().default('PENDING').$type<JobStatus>(),
  createdBy: uuid('created_by').notNull().references(() => users.id),
  payload: jsonb('payload').$type<Record<string, unknown>>(),
  result: jsonb('result').$type<Record<string, unknown>>(),
  lastError: text('last_error'),
  attempt: integer('attempt').default(0).notNull(),
  maxAttempts: integer('max_attempts').default(3).notNull(),
  startedAt: timestamp('started_at'),
  finishedAt: timestamp('finished_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (t) => [
  index('idx_election_jobs_portal_election').on(t.portalElectionId),
  index('idx_election_jobs_status').on(t.status, t.createdAt),
  uniqueIndex('election_jobs_single_inflight')
    .on(t.portalElectionId, t.kind)
    .where(sql`status in ('PENDING','RUNNING')`),
])

export const electionJobLogs = pgTable('election_job_logs', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  jobId: uuid('job_id').notNull().references(() => electionJobs.id, { onDelete: 'cascade' }),
  seq: integer('seq').notNull(),
  stream: varchar('stream', { length: 8 }).notNull().$type<JobLogStream>(),
  chunk: text('chunk').notNull(),
  ts: timestamp('ts').defaultNow().notNull(),
}, (t) => [
  index('idx_job_logs_job_seq').on(t.jobId, t.seq),
])

export type ElectionJob = typeof electionJobs.$inferSelect
export type NewElectionJob = typeof electionJobs.$inferInsert
export type ElectionJobLog = typeof electionJobLogs.$inferSelect

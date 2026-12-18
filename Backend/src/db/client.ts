import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import * as schema from './schema/index.js'
import { env } from '../config/env.js'

const connection = postgres(env.DATABASE_URL)

export const db = drizzle({ client: connection, schema })

export type Database = typeof db

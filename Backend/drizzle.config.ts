import 'dotenv/config'
import { existsSync } from 'node:fs'
import { defineConfig } from 'drizzle-kit'

export default defineConfig({
  schema: existsSync('./src/db/schema/index.ts')
    ? './src/db/schema/index.ts'
    : './dist/db/schema/index.js',
  dialect: 'postgresql',
  dbCredentials: {
    url: process.env.DATABASE_URL!,
  },
})

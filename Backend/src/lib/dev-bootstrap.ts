import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { env } from '../config/env.js'
import { logger } from './logger.js'
import { ensureIsolatedTestingUser } from './test-user-seed.js'

function recentOutput(stdout: string, stderr: string): string {
  const lines = `${stdout}\n${stderr}`
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter(Boolean)

  return lines.slice(-20).join('\n')
}

export async function syncSchemaOnBoot(): Promise<void> {
  if (env.NODE_ENV !== 'development' || process.env.SKIP_DB_SYNC === 'true') {
    return
  }

  const currentDir = path.dirname(fileURLToPath(import.meta.url))
  const rootDir = path.resolve(currentDir, '../..')
  const scriptPath = path.join(rootDir, 'scripts', 'sync-db.ts')

  logger.info('Syncing database schema before starting the development server...')

  const result = spawnSync(
    process.execPath,
    ['--experimental-strip-types', scriptPath],
    {
      cwd: rootDir,
      encoding: 'utf8',
      stdio: 'pipe',
      env: process.env,
    },
  )

  if (result.error) {
    throw new Error(`Database schema sync failed: ${result.error.message}`)
  }

  if (result.status !== 0) {
    const output = recentOutput(result.stdout ?? '', result.stderr ?? '')
    throw new Error(output || 'Database schema sync failed')
  }
}

export async function seedExampleUserOnBoot(): Promise<void> {
  if (env.NODE_ENV !== 'development' || process.env.SKIP_DEV_TEST_USER_BOOTSTRAP === 'true') {
    return
  }

  const result = await ensureIsolatedTestingUser()
  if (result.status === 'missing') {
    return
  }

  if (result.status === 'created') {
    logger.info('Seeded isolated testing user from local config', {
      email: result.email,
      configPath: result.configPath,
    })
    return
  }

  if (result.status === 'kept') {
    logger.info('Isolated testing user already exists; keeping current credentials', {
      email: result.email,
      configPath: result.configPath,
    })
    return
  }

  logger.info('Refreshed isolated testing user credentials from local config', {
    email: result.email,
    configPath: result.configPath,
  })
}

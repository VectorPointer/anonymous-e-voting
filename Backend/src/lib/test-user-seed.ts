import path from 'node:path'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import bcrypt from 'bcrypt'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '../db/client.js'
import { users } from '../db/schema/index.js'

const TEST_USER_CONFIG_SCHEMA = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(128),
  name: z.string().trim().min(1).max(255).optional(),
  resetPasswordOnBoot: z.boolean().optional().default(true),
})

const SALT_ROUNDS = 12
export const LOCAL_TEST_USER_CONFIG_RELATIVE_PATH = 'testing/example-user.local.json'

export type TestUserSeedResult =
  | { status: 'missing'; configPath: string }
  | { status: 'created'; email: string; configPath: string }
  | { status: 'updated'; email: string; configPath: string }
  | { status: 'kept'; email: string; configPath: string }

function defaultConfigPath(): string {
  const currentDir = path.dirname(fileURLToPath(import.meta.url))
  const rootDir = path.resolve(currentDir, '../..')
  return path.join(rootDir, LOCAL_TEST_USER_CONFIG_RELATIVE_PATH)
}

export async function ensureIsolatedTestingUser({
  configPath = defaultConfigPath(),
  requireConfig = false,
}: {
  configPath?: string
  requireConfig?: boolean
} = {}): Promise<TestUserSeedResult> {
  if (!existsSync(configPath)) {
    if (requireConfig) {
      throw new Error(`No se ha encontrado la config local del usuario de testing en ${configPath}. Ejecuta npm run setup en la raiz o en Backend/ primero.`)
    }

    return { status: 'missing', configPath }
  }

  const rawConfig = JSON.parse(readFileSync(configPath, 'utf8'))
  const parsedConfig = TEST_USER_CONFIG_SCHEMA.safeParse(rawConfig)
  if (!parsedConfig.success) {
    const issues = parsedConfig.error.issues
      .map((issue) => `${issue.path.join('.') || '<root>'}: ${issue.message}`)
      .join('; ')
    throw new Error(`La config local del usuario de testing en ${configPath} no es valida: ${issues}`)
  }

  const config = parsedConfig.data
  const normalizedEmail = config.email.trim().toLowerCase()
  const trimmedName = config.name?.trim() || null

  const [existingUser] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, normalizedEmail))
    .limit(1)

  if (existingUser && !config.resetPasswordOnBoot) {
    return {
      status: 'kept',
      email: normalizedEmail,
      configPath,
    }
  }

  const passwordHash = await bcrypt.hash(config.password, SALT_ROUNDS)

  if (!existingUser) {
    await db
      .insert(users)
      .values({
        email: normalizedEmail,
        passwordHash,
        name: trimmedName,
      })

    return {
      status: 'created',
      email: normalizedEmail,
      configPath,
    }
  }

  await db
    .update(users)
    .set({
      passwordHash,
      name: trimmedName,
      updatedAt: new Date(),
    })
    .where(eq(users.id, existingUser.id))

  return {
    status: 'updated',
    email: normalizedEmail,
    configPath,
  }
}

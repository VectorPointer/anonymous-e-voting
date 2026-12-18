/**
 * delete-election.ts
 *
 * Deletes an election (must be in SETUP state) using the local test-user credentials.
 * Also removes the .dev-election file if it matches the deleted UUID.
 *
 * Usage:
 *   npm run delete:election
 *   ELECTION_UUID=<uuid> npm run delete:election
 */

import { readFileSync, rmSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const BACKEND_URL  = process.env.BACKEND_URL ?? 'http://localhost:3000'

const SCRIPT_DIR        = path.dirname(fileURLToPath(import.meta.url))
const WORKSPACE_ROOT    = path.resolve(SCRIPT_DIR, '..')
const REPO_ROOT         = path.resolve(WORKSPACE_ROOT, '..')
const USER_CONFIG       = path.join(WORKSPACE_ROOT, 'testing', 'example-user.local.json')
const DEV_ELECTION_FILE = path.join(REPO_ROOT, '.dev-election')

function readDevElection(): string | undefined {
  try { return readFileSync(DEV_ELECTION_FILE, 'utf8').trim() } catch { return undefined }
}

const ELECTION_UUID = process.env.ELECTION_UUID ?? process.argv[2] ?? readDevElection()

if (!ELECTION_UUID) {
  console.error('Error: ELECTION_UUID is required.')
  console.error('Usage: ELECTION_UUID=<uuid> npm run delete:election')
  process.exit(1)
}

// ── Load test user credentials ────────────────────────────────────────────────

let credentials: { email: string; password: string }
try {
  credentials = JSON.parse(readFileSync(USER_CONFIG, 'utf8'))
} catch {
  console.error(`Error: test user config not found at ${USER_CONFIG}`)
  console.error('Run: npm run load:test-user')
  process.exit(1)
}

// ── Helpers ───────────────────────────────────────────────────────────────────

async function api<T>(path: string, { method = 'GET', body, token }: { method?: string; body?: unknown; token?: string } = {}): Promise<T | null> {
  const res = await fetch(`${BACKEND_URL}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })

  if (res.status === 204) return null

  const data = await res.json() as T & { message?: string }
  if (!res.ok) {
    throw new Error((data as { message?: string }).message ?? `${method} ${path} → ${res.status}`)
  }
  return data
}

// ── Main ──────────────────────────────────────────────────────────────────────

async function main() {
  // 1. Login
  process.stdout.write(`Logging in as ${credentials.email}… `)
  const auth = await api<{ accessToken: string }>('/api/auth/login', {
    method: 'POST',
    body: { email: credentials.email, password: credentials.password },
  })
  console.log('OK')

  // 2. Delete election
  process.stdout.write(`Deleting election ${ELECTION_UUID}… `)
  await api(`/api/elections/${ELECTION_UUID}`, {
    method: 'DELETE',
    token: (auth as { accessToken: string }).accessToken,
  })
  console.log('OK')

  // 3. Clean up .dev-election if it points to the deleted UUID
  const saved = readDevElection()
  if (saved === ELECTION_UUID) {
    rmSync(DEV_ELECTION_FILE, { force: true })
    console.log(`.dev-election removed`)
  }

  console.log(`\nElection ${ELECTION_UUID} deleted.`)
}

main().catch(err => {
  console.error('\nFatal:', err instanceof Error ? err.message : err)
  process.exit(1)
})

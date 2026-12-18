/**
 * open-registration.ts
 *
 * Transitions an election from SETUP to REGISTRATION, locking the election
 * configuration and opening the voter registration window.
 * Must be called after `upload:census` and before `freeze:census`.
 *
 * Usage:
 *   ELECTION_UUID=<uuid> npm run open:registration
 */

import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const BACKEND_URL  = process.env.BACKEND_URL  ?? 'http://localhost:3000'
const FRONTEND_URL = process.env.FRONTEND_URL ?? 'http://localhost:5173'

const SCRIPT_DIR     = path.dirname(fileURLToPath(import.meta.url))
const WORKSPACE_ROOT = path.resolve(SCRIPT_DIR, '../..')
const USER_CONFIG    = path.join(WORKSPACE_ROOT, 'Backend', 'testing', 'example-user.local.json')

function readDevElection(): string | undefined {
  try { return readFileSync(path.join(WORKSPACE_ROOT, '.dev-election'), 'utf8').trim() } catch { return undefined }
}

const ELECTION_UUID = process.env.ELECTION_UUID ?? process.argv[2] ?? readDevElection()

if (!ELECTION_UUID) {
  console.error('Error: ELECTION_UUID is required.')
  console.error('Usage: ELECTION_UUID=<uuid> npm run open:registration')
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

async function api<T>(
  path: string,
  { method = 'GET', body, token }: { method?: string; body?: unknown; token?: string } = {},
): Promise<T> {
  const res = await fetch(`${BACKEND_URL}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })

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

  // 2. Open registration (SETUP → REGISTRATION)
  process.stdout.write(`Opening voter registration for election ${ELECTION_UUID}… `)
  await api(`/api/elections/${ELECTION_UUID}/open-registration`, {
    method: 'POST',
    token: auth.accessToken,
  })
  console.log('OK')

  const voterUrl = `${FRONTEND_URL}/e/${encodeURIComponent(ELECTION_UUID)}`
  console.log(`\nVoter registration link: ${voterUrl}`)
}

main().catch(err => {
  console.error('\nFatal:', err instanceof Error ? err.message : err)
  process.exit(1)
})

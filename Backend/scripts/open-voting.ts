/**
 * open-voting.ts
 *
 * Transitions an election from REGISTRATION to VOTING, making it live for voters.
 * Must be called after `freeze:census` and `deploy-chain`.
 *
 * Usage:
 *   ELECTION_UUID=<uuid> npm run open:voting
 */

import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const BACKEND_URL  = process.env.BACKEND_URL  ?? 'http://localhost:3000'

const SCRIPT_DIR     = path.dirname(fileURLToPath(import.meta.url))
const WORKSPACE_ROOT = path.resolve(SCRIPT_DIR, '../..')
const USER_CONFIG    = path.join(WORKSPACE_ROOT, 'Backend', 'testing', 'example-user.local.json')

function readDevElection(): string | undefined {
  try { return readFileSync(path.join(WORKSPACE_ROOT, '.dev-election'), 'utf8').trim() } catch { return undefined }
}

const ELECTION_UUID = process.env.ELECTION_UUID ?? process.argv[2] ?? readDevElection()

if (!ELECTION_UUID) {
  console.error('Error: ELECTION_UUID is required.')
  console.error('Usage: ELECTION_UUID=<uuid> npm run open:voting')
  process.exit(1)
}

let credentials: { email: string; password: string }
try {
  credentials = JSON.parse(readFileSync(USER_CONFIG, 'utf8'))
} catch {
  console.error(`Error: test user config not found at ${USER_CONFIG}`)
  console.error('Run: npm run load:test-user')
  process.exit(1)
}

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

async function main() {
  process.stdout.write(`Logging in as ${credentials.email}… `)
  const auth = await api<{ accessToken: string }>('/api/auth/login', {
    method: 'POST',
    body: { email: credentials.email, password: credentials.password },
  })
  console.log('OK')

  process.stdout.write(`Opening voting for election ${ELECTION_UUID}… `)
  await api(`/api/elections/${ELECTION_UUID}/open`, {
    method: 'POST',
    token: auth.accessToken,
  })
  console.log('OK')

  console.log('\nElection is now VOTING. Voters can submit ballots.')
}

main().catch(err => {
  console.error('\nFatal:', err instanceof Error ? err.message : err)
  process.exit(1)
})

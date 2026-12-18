/**
 * upload-census.ts
 *
 * Uploads the voter census CSV to an election (roster only — does NOT open
 * registration). Run `npm run open:registration` as a separate step once
 * the census is ready.
 *
 * Usage:
 *   ELECTION_UUID=<uuid> npm run upload:census
 *   ELECTION_UUID=<uuid> CENSUS_CSV=CA/test/example-census.csv npm run upload:census
 */

import { readFileSync } from 'node:fs'
import { execSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const BACKEND_URL    = process.env.BACKEND_URL   ?? 'http://localhost:3000'
const FRONTEND_URL   = process.env.FRONTEND_URL  ?? 'http://localhost:5173'

const SCRIPT_DIR     = path.dirname(fileURLToPath(import.meta.url))
const WORKSPACE_ROOT = path.resolve(SCRIPT_DIR, '../..')
const USER_CONFIG    = path.join(WORKSPACE_ROOT, 'Backend', 'testing', 'example-user.local.json')
const CSV_PATH       = process.env.CENSUS_CSV
  ?? path.join(WORKSPACE_ROOT, 'CA', 'test', 'example-census.csv')

function readDevElection(): string | undefined {
  try { return readFileSync(path.join(WORKSPACE_ROOT, '.dev-election'), 'utf8').trim() } catch { return undefined }
}

const ELECTION_UUID  = process.env.ELECTION_UUID ?? process.argv[2] ?? readDevElection()

if (!ELECTION_UUID) {
  console.error('Error: ELECTION_UUID is required.')
  console.error('Usage: ELECTION_UUID=<uuid> npm run upload:census')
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

async function api<T>(path: string, { method = 'GET', body, token }: { method?: string; body?: unknown; token?: string } = {}): Promise<T> {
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

function openBrowser(url: string) {
  const openCmd = process.platform === 'darwin' ? 'open'
    : process.platform === 'win32' ? 'start'
    : 'xdg-open'
  try {
    execSync(`${openCmd} "${url}"`)
  } catch {
    console.log(`  Open manually: ${url}`)
  }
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

  // 2. Upload census
  const csv = readFileSync(CSV_PATH, 'utf8')
  const lines = csv.split('\n').filter(l => l.trim()).length
  process.stdout.write(`Uploading census (${lines} voters) from ${CSV_PATH}… `)
  const upload = await api<{ rows: number; inserted: number }>(`/api/elections/${ELECTION_UUID}/census`, {
    method: 'POST',
    token: auth.accessToken,
    body: { csv },
  })
  console.log(`OK — ${upload.inserted} rows inserted`)

  // 3. Open pages in browser (skipped in automated contexts)
  const adminRedirect  = `/workspace/e/${encodeURIComponent(ELECTION_UUID)}`
  const adminUrl       = `${FRONTEND_URL}/dev/admin?token=${encodeURIComponent(auth.accessToken)}&redirect=${encodeURIComponent(adminRedirect)}`
  const voterUrl       = `${FRONTEND_URL}/e/${encodeURIComponent(ELECTION_UUID)}`

  console.log(`\nRun \`npm run open:registration\` to open voter registration.`)

  if (!process.env.PTI_NO_BROWSER) {
    openBrowser(adminUrl)
  }

  console.log(`Voter registration URL (available after open:registration): ${voterUrl}`)
}

main().catch(err => {
  console.error('\nFatal:', err instanceof Error ? err.message : err)
  process.exit(1)
})

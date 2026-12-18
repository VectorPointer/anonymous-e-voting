/**
 * create-test-election.ts
 *
 * Creates a quick test election (title: "prueba", options: A/B,
 * openTime: now, closeTime: now + 1 week) using the local test-user
 * credentials, then opens the admin page in the browser.
 *
 * Usage:
 *   npm run create:election
 *   TITLE="mi elección" OPTIONS="Sí,No" npm run create:election
 */

import { readFileSync, writeFileSync } from 'node:fs'
import { execSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const BACKEND_URL   = process.env.BACKEND_URL  ?? 'http://localhost:3000'
const FRONTEND_URL  = process.env.FRONTEND_URL ?? 'http://localhost:5173'
const TITLE         = process.env.TITLE        ?? 'prueba'
const OPTIONS       = (process.env.OPTIONS ?? 'A,B').split(',').map(s => s.trim()).filter(Boolean)

const SCRIPT_DIR        = path.dirname(fileURLToPath(import.meta.url))
const WORKSPACE_ROOT    = path.resolve(SCRIPT_DIR, '..')
const REPO_ROOT         = path.resolve(WORKSPACE_ROOT, '..')
const USER_CONFIG       = path.join(WORKSPACE_ROOT, 'testing', 'example-user.local.json')
const DEV_ELECTION_FILE = path.join(REPO_ROOT, '.dev-election')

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

// ── Main ──────────────────────────────────────────────────────────────────────

async function main() {
  // 1. Login
  process.stdout.write(`Logging in as ${credentials.email}… `)
  const auth = await api<{ accessToken: string }>('/api/auth/login', {
    method: 'POST',
    body: { email: credentials.email, password: credentials.password },
  })
  console.log('OK')

  // 2. Create election
  const now       = new Date()
  const nextWeek  = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000)

  process.stdout.write(`Creating election "${TITLE}" [${OPTIONS.join(', ')}]… `)
  const election = await api<{ portalElectionId: string; title: string }>('/api/elections', {
    method: 'POST',
    token: auth.accessToken,
    body: {
      title:     TITLE,
      options:   OPTIONS,
      openTime:  now.toISOString(),
      closeTime: nextWeek.toISOString(),
      tier:      'free',
    },
  })
  console.log(`OK — id: ${election.portalElectionId}`)

  // Save UUID so other scripts can pick it up without needing ELECTION_UUID env var
  writeFileSync(DEV_ELECTION_FILE, election.portalElectionId, 'utf8')
  console.log(`UUID saved → ${DEV_ELECTION_FILE}`)

  // 3. Open admin page with auth pre-injected (skipped in automated contexts)
  const redirect  = `/workspace/e/${encodeURIComponent(election.portalElectionId)}`
  const url       = `${FRONTEND_URL}/dev/admin?token=${encodeURIComponent(auth.accessToken)}&redirect=${encodeURIComponent(redirect)}`

  if (!process.env.PTI_NO_BROWSER) {
    console.log(`\nOpening admin page for "${election.title}"…`)
    const openCmd = process.platform === 'darwin' ? 'open'
      : process.platform === 'win32' ? 'start'
      : 'xdg-open'
    try {
      execSync(`${openCmd} "${url}"`)
    } catch {
      console.log(`Could not open browser automatically. Open this URL manually:\n\n${url}\n`)
    }
  }
}

main().catch(err => {
  console.error('\nFatal:', err instanceof Error ? err.message : err)
  process.exit(1)
})

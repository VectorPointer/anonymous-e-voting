/**
 * seed-voters.ts
 *
 * Registers all voters from a census CSV against the CA for a given election.
 * Intended for local development / testing only.
 *
 * Usage:
 *   ELECTION_UUID=<uuid> npm run seed:voters
 *   ELECTION_UUID=<uuid> VOTER_PIN=123456 CENSUS_CSV=CA/test/example-census.csv npm run seed:voters
 */

import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url))
const WORKSPACE_ROOT = path.resolve(SCRIPT_DIR, '../..')

function readDevElection(): string | undefined {
  try { return readFileSync(path.join(WORKSPACE_ROOT, '.dev-election'), 'utf8').trim() } catch { return undefined }
}

const ELECTION_UUID = process.env.ELECTION_UUID ?? process.argv[2] ?? readDevElection()
const PIN = process.env.VOTER_PIN ?? '123456'
const CA_URL = process.env.CA_URL ?? 'http://localhost:4000'

const CSV_PATH = process.env.CENSUS_CSV
  ?? path.join(WORKSPACE_ROOT, 'CA/test/example-census.csv')

if (!ELECTION_UUID) {
  console.error('Error: ELECTION_UUID is required.')
  console.error('Usage: ELECTION_UUID=<uuid> npm run seed:voters')
  process.exit(1)
}

const FIELD_BYTES = 32

function fieldHexToBytes(hex: string): Uint8Array {
  const normalized = hex.trim()
  if (!/^0x[a-fA-F0-9]{64}$/.test(normalized)) {
    throw new Error(`Expected 0x-prefixed 32-byte hex, got: ${normalized}`)
  }
  const raw = normalized.slice(2)
  const bytes = new Uint8Array(FIELD_BYTES)
  for (let i = 0; i < FIELD_BYTES; i++) {
    bytes[i] = parseInt(raw.slice(i * 2, i * 2 + 2), 16)
  }
  return Uint8Array.from(bytes).reverse()
}

function bytesToFieldHex(bytes: Uint8Array): string {
  const reversed = Uint8Array.from(bytes).reverse()
  return `0x${Array.from(reversed).map(b => b.toString(16).padStart(2, '0')).join('')}`
}

function parseCsv(filePath: string): { user: string; code: string }[] {
  return readFileSync(filePath, 'utf8')
    .split('\n')
    .map(l => l.trim())
    .filter(Boolean)
    .map((line, i) => {
      const parts = line.split(';').map(s => s.trim())
      if (parts.length !== 2 || !parts[0] || !parts[1]) {
        throw new Error(`Invalid CSV line ${i + 1}: "${line}"`)
      }
      return { user: parts[0], code: parts[1] }
    })
}



async function loadCryptoCore(): Promise<{
  Identity: {
    create(): {
      commitmentForElection(input: Uint8Array): Uint8Array
      seal(pin: string): Uint8Array
      free(): void
    }
  }
}> {
  const wasmPath = path.join(WORKSPACE_ROOT, 'Circuit-ZK/crypto-core/pkg/node/crypto_core.js')
  return import(wasmPath) as Promise<any>
}

async function main() {
  console.log(`\nSeeding voters for election: ${ELECTION_UUID}`)
  console.log(`  CA      : ${CA_URL}`)
  console.log(`  CSV     : ${CSV_PATH}`)
  console.log(`  PIN     : ${PIN}\n`)

  // protocolElectionId is derived deterministically from the portal UUID —
  // no on-chain state required, so seed-voters can run before deploy-chain.
  const protocolElectionId = '0x' + ELECTION_UUID.replace(/-/g, '').padStart(64, '0')
  console.log(`Protocol Election ID : ${protocolElectionId}\n`)

  const protocolElectionIdBytes = fieldHexToBytes(protocolElectionId)
  const crypto = await loadCryptoCore()
  const voters = parseCsv(CSV_PATH)
  console.log(`Voters  : ${voters.length}\n`)

  let registered = 0
  let skipped = 0
  let failed = 0
  const seedRecords: { user: string; commitment: string; sealedIdentity: string }[] = []

  for (const { user, code } of voters) {
    process.stdout.write(`  ${user.padEnd(12)} `)

    const accessRes = await fetch(
      `${CA_URL}/api/elections/${ELECTION_UUID}/registration-access`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user, code }),
      },
    )

    if (!accessRes.ok) {
      let msg = accessRes.statusText
      try {
        const err = await accessRes.json() as { message?: string }
        msg = err.message ?? msg
      } catch { /* non-JSON error body (e.g. rate-limiter HTML) — use statusText */ }
      if (accessRes.status === 409) {
        console.log(`SKIP  - ${msg}`)
        skipped++
      } else {
        console.log(`FAIL  - ${accessRes.status}: ${msg}`)
        failed++
      }
      continue
    }

    const { registrationToken } = await accessRes.json() as { registrationToken: string }
    const identity = crypto.Identity.create()
    const commitmentBytes = identity.commitmentForElection(protocolElectionIdBytes)
    const commitment = bytesToFieldHex(commitmentBytes)
    const sealedBytes = identity.seal(PIN)
    identity.free()

    const registerRes = await fetch(
      `${CA_URL}/api/elections/${ELECTION_UUID}/register`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ commitment, registrationToken }),
      },
    )

    if (!registerRes.ok) {
      let msg = registerRes.statusText
      try {
        const err = await registerRes.json() as { message?: string }
        msg = err.message ?? msg
      } catch { /* non-JSON error body */ }
      console.log(`FAIL  - ${registerRes.status}: ${msg}`)
      failed++
      continue
    }

    console.log(`OK    - ${commitment.slice(0, 18)}...`)
    registered++
    seedRecords.push({
      user,
      commitment,
      sealedIdentity: Buffer.from(sealedBytes).toString('base64'),
    })
  }

  console.log(`\nResult: ${registered} registered, ${skipped} skipped, ${failed} failed`)

  if (seedRecords.length > 0) {
    const seedsDir = path.join(WORKSPACE_ROOT, '.dev-seeds')
    mkdirSync(seedsDir, { recursive: true })
    const seedsFile = path.join(seedsDir, `${ELECTION_UUID}.json`)
    writeFileSync(
      seedsFile,
      JSON.stringify(
        {
          electionId: ELECTION_UUID,
          pin: PIN,
          generatedAt: new Date().toISOString(),
          voters: seedRecords,
        },
        null,
        2,
      ),
    )
    console.log(`\nSeeds saved -> ${seedsFile}`)
    console.log(`To vote as a seeded voter: npm run open:voter -- <user>`)
  }

  if (failed > 0) process.exit(1)
}

main().catch(err => {
  console.error('\nFatal:', err instanceof Error ? err.message : err)
  process.exit(1)
})

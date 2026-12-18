// Calls `npm run freeze:census` (Backend script) to close voter registration
// and derive the census Merkle root from voter commitments via the CA.
// Must run after `dkg` so the tallyPublicKey is available for artifact
// validation, and before `deploy-chain` which requires merkleRoot in the
// public bundle.

import path from 'node:path'
import { runCommand } from '../lib/command.mjs'

export const meta = {
  name: 'freeze-census',
  description: 'Close voter registration and compute Merkle root via `Backend freeze:census`',
  requires: ['election-id'],
}

export async function check(ctx) {
  const m = ctx.manifest.read()
  if (!m.electionIds?.current) return { ok: false, reason: 'no electionId in manifest — run create-election first' }
  return { ok: true }
}

export async function run(_argv, ctx) {
  const m = ctx.manifest.read()
  const r = await runCommand(
    'npm',
    ['--prefix', path.join(ctx.repoRoot, 'Backend'), 'run', 'freeze:census'],
    {
      env: {
        ...process.env,
        ELECTION_UUID: m.electionIds.current,
      },
      log: ctx.log,
    },
  )
  if (r.status !== 0) throw new Error(`freeze:census exited ${r.status}`)
}

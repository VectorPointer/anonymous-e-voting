/**
 * CLI: Start a Trustee Tally Node.
 *
 * Usage:
 *   TRUSTEE_ID=empresa TRUSTEE_INDEX=1 \
 *   TALLY_ID=... PROTOCOL_ELECTION_ID=0x... CEREMONY_ID=... \
 *   THRESHOLD=2 TRUSTEE_COUNT=3 CANDIDATE_COUNT=4 \
 *   ROUTER_WS_URL=ws://router.isego.local:8080 \
 *   tsx src/cli/trustee-tally.ts
 *
 * The trustee connects OUT to the TrusteeRouter and participates in the
 * Threshold-Decryption ceremony. Secrets never leave the machine.
 */
import { LocalStore } from '../storage/local-store.js'
import { TallyNode } from '../decrypt/tally-client.js'

function requiredEnv(name: string): string {
  const value = process.env[name]
  if (!value) {
    console.error(`Missing required env var: ${name}`)
    process.exit(1)
  }
  return value
}

function requiredPositiveInt(name: string): number {
  const raw = requiredEnv(name)
  const value = Number.parseInt(raw, 10)
  if (!Number.isInteger(value) || value < 1) {
    console.error(`${name} must be a positive integer (got "${raw}")`)
    process.exit(1)
  }
  return value
}

async function main() {
  const routerUrl = process.env.ROUTER_WS_URL ?? 'ws://localhost:8080'
  const tallyId = requiredEnv('TALLY_ID')
  const protocolElectionId = requiredEnv('PROTOCOL_ELECTION_ID')
  const ceremonyId = requiredEnv('CEREMONY_ID')
  const trusteeId = requiredEnv('TRUSTEE_ID')
  const trusteeIndex = requiredPositiveInt('TRUSTEE_INDEX')
  const threshold = requiredPositiveInt('THRESHOLD')
  const trusteeCount = requiredPositiveInt('TRUSTEE_COUNT')
  const candidateCount = requiredPositiveInt('CANDIDATE_COUNT')
  const sourceIp = process.env.TRUSTEE_SOURCE_IP
  const checkpointPassphrase = process.env.CHECKPOINT_PASSPHRASE

  const store = new LocalStore(
    process.env.DATA_DIR ?? `./data/${trusteeId}`,
    checkpointPassphrase,
  )

  console.log(`Starting Tally Node [${trusteeId}]...`)
  console.log(`  Router:         ${routerUrl}`)
  console.log(`  Tally:          ${tallyId}`)
  console.log(`  Protocol Election: ${protocolElectionId}`)
  console.log(`  Ceremony (DKG): ${ceremonyId}`)
  console.log(`  Index:          ${trusteeIndex} (threshold ${threshold}-of-${trusteeCount})`)
  console.log(`  Candidates:     ${candidateCount}`)
  if (sourceIp) console.log(`  Source IP:      ${sourceIp}`)

  const node = new TallyNode({
    routerUrl,
    tallyId,
    protocolElectionId,
    ceremonyId,
    trusteeId,
    trusteeIndex,
    threshold,
    trusteeCount,
    candidateCount,
    sourceIp,
    store,
  })

  const result = await node.run()

  console.log('\n=== TALLY COMPLETE ===')
  console.log(`Tally ID:              ${result.tallyId}`)
  console.log(`Result hash:           ${result.resultHash}`)
  console.log(`Artifact hash:         ${result.tallyHash}`)
  console.log(`Participating trustees: ${result.participatingTrustees}`)
}

main().catch((error) => {
  console.error('Fatal error:', error)
  process.exit(1)
})

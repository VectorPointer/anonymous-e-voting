/**
 * CLI: Start the Isego DKG Relay Server.
 *
 * Usage: tsx src/cli/relay.ts
 *
 * Reads ceremony config from environment variables.
 */
import { buildCeremonyConfig } from '../../../../Shared/crypto/dkg-contracts.js'
import { LocalStore } from '../storage/local-store.js'
import { RelayServer } from '../dkg/relay-server.js'

function requiredEnv(name: string): string {
  const value = process.env[name]
  if (!value) {
    console.error(`Missing required env var: ${name}`)
    process.exit(1)
  }

  return value
}

function parseCsvEnv(name: string): string[] {
  const values = requiredEnv(name)
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean)

  if (values.length === 0) {
    console.error(`Env var ${name} must contain at least one value`)
    process.exit(1)
  }

  return values
}

async function main() {
  const port = parseInt(process.env.RELAY_PORT ?? '8080', 10)
  const ceremonyId = requiredEnv('CEREMONY_ID')
  const protocolElectionId = requiredEnv('PROTOCOL_ELECTION_ID')
  const threshold = parseInt(requiredEnv('THRESHOLD'), 10)
  const trusteeIds = parseCsvEnv('TRUSTEE_IDS')
  const skipIpAuth = process.env.RELAY_DEV_SKIP_IP_AUTH === '1'
  const trusteeIps = skipIpAuth ? trusteeIds.map(() => '') : parseCsvEnv('TRUSTEE_IPS')

  if (trusteeIds.length !== trusteeIps.length) {
    console.error('TRUSTEE_IDS and TRUSTEE_IPS must contain the same number of entries')
    process.exit(1)
  }

  const trustees = trusteeIds.map((trusteeId, index) => ({
    trusteeId,
    trusteeIndex: index + 1,
    allowedIps: skipIpAuth ? [] : [trusteeIps[index]],
  }))

  const ceremony = buildCeremonyConfig({
    ceremonyId,
    protocolElectionId,
    threshold,
    trustees,
    skipIpAuth,
  })

  console.log('Starting DKG Relay Server...')
  console.log(`  Ceremony: ${ceremonyId}`)
  console.log(`  Protocol Election: ${protocolElectionId}`)
  console.log(`  Threshold: ${threshold}-of-${ceremony.trusteeCount}`)
  if (skipIpAuth) {
    console.log(`  Trustees: ${trustees.map((trustee) => trustee.trusteeId).join(', ')} (IP auth disabled)`)
  } else {
    console.log(`  Trustees: ${trustees.map((trustee) => `${trustee.trusteeId}@${trustee.allowedIps[0]}`).join(', ')}`)
  }

  const store = new LocalStore(process.env.DATA_DIR ?? './data/relay')
  const tlsCertFile = process.env.RELAY_TLS_CERT_FILE
  const tlsKeyFile = process.env.RELAY_TLS_KEY_FILE
  const tls = tlsCertFile && tlsKeyFile
    ? { certFile: tlsCertFile, keyFile: tlsKeyFile }
    : undefined
  const relay = new RelayServer({ port, ceremony, store, tls })

  relay.onCeremonyComplete((session) => {
    console.log('\n=== DKG CEREMONY COMPLETE ===')
    console.log(`Transcript entries: ${session.transcript.length}`)
    console.log(`Transcript hash:    ${session.transcriptHash}`)
    console.log('Relay transcript persisted for audit.')
  })

  await relay.start()

  process.on('SIGINT', async () => {
    console.log('\nShutting down relay...')
    await relay.stop()
    process.exit(0)
  })

  process.on('SIGTERM', async () => {
    await relay.stop()
    process.exit(0)
  })
}

main().catch((error) => {
  console.error('Fatal error:', error)
  process.exit(1)
})

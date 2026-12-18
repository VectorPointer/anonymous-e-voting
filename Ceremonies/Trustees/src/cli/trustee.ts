/**
 * CLI: Start a Trustee DKG Node.
 *
 * Usage: TRUSTEE_ID=empresa TRUSTEE_INDEX=1 tsx src/cli/trustee.ts
 */
import { BackendArtifactPublisher } from '../dkg/artifact-publisher.js'
import { LocalStore } from '../storage/local-store.js'
import { TrusteeNode } from '../dkg/relay-client.js'

function requiredEnv(name: string): string {
  const value = process.env[name]
  if (!value) {
    console.error(`Missing required env var: ${name}`)
    process.exit(1)
  }

  return value
}

function optionalEnv(name: string): string | undefined {
  const value = process.env[name]?.trim()
  return value && value.length > 0 ? value : undefined
}

function optionalPositiveIntEnv(name: string): number | undefined {
  const value = optionalEnv(name)
  if (!value) {
    return undefined
  }

  const parsed = Number.parseInt(value, 10)
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new Error(`${name} must be a positive integer`)
  }

  return parsed
}

async function main() {
  const relayUrl = process.env.RELAY_URL ?? 'ws://localhost:8080'
  const ceremonyId = requiredEnv('CEREMONY_ID')
  const protocolElectionId = requiredEnv('PROTOCOL_ELECTION_ID')
  const trusteeId = requiredEnv('TRUSTEE_ID')
  const trusteeIndex = parseInt(requiredEnv('TRUSTEE_INDEX'), 10)
  const threshold = parseInt(requiredEnv('THRESHOLD'), 10)
  const trusteeCount = parseInt(requiredEnv('TRUSTEE_COUNT'), 10)
  const sourceIp = process.env.TRUSTEE_SOURCE_IP
  const backendBaseUrl = optionalEnv('BACKEND_BASE_URL')
  const portalElectionId = optionalEnv('PORTAL_ELECTION_ID')
  const backendImportTrusteeId = optionalEnv('BACKEND_IMPORT_TRUSTEE_ID')
  const internalApiKey = optionalEnv('INTERNAL_API_KEY')
  if (backendBaseUrl || internalApiKey || portalElectionId) {
    if (!backendBaseUrl || !internalApiKey || !portalElectionId) {
      throw new Error('BACKEND_BASE_URL, INTERNAL_API_KEY and PORTAL_ELECTION_ID must be configured together')
    }
  }

  const backendArtifactPublisher = backendBaseUrl && internalApiKey && portalElectionId
    ? new BackendArtifactPublisher({
      baseUrl: backendBaseUrl,
      apiKey: internalApiKey,
      callerService: 'trustee',
      portalElectionId,
      publisherTrusteeId: backendImportTrusteeId ?? null,
      timeoutMs: optionalPositiveIntEnv('BACKEND_IMPORT_TIMEOUT_MS'),
      retryCount: optionalPositiveIntEnv('BACKEND_IMPORT_RETRIES'),
      retryDelayMs: optionalPositiveIntEnv('BACKEND_IMPORT_RETRY_DELAY_MS'),
    })
    : null

  console.log(`Starting Trustee Node [${trusteeId}]...`)
  console.log(`  Relay: ${relayUrl}`)
  console.log(`  Ceremony: ${ceremonyId}`)
  console.log(`  Index: ${trusteeIndex} (threshold ${threshold}-of-${trusteeCount})`)
  if (sourceIp) {
    console.log(`  Source IP: ${sourceIp}`)
  }
  if (backendArtifactPublisher) {
    console.log(`  Backend: ${backendBaseUrl}`)
    if (backendImportTrusteeId) {
      console.log(`  Backend Publisher Trustee: ${backendImportTrusteeId}`)
    }
  }

  const checkpointPassphrase = process.env.CHECKPOINT_PASSPHRASE
  const store = new LocalStore(process.env.DATA_DIR ?? `./data/${trusteeId}`, checkpointPassphrase)

  // Retry pending backend import from a previous crashed run
  if (backendArtifactPublisher) {
    const pendingResult = await TrusteeNode.retryPendingBackendImport(
      { ceremonyId, trusteeId },
      store,
      backendArtifactPublisher,
    )

    if (pendingResult) {
      if (pendingResult.status === 'imported') {
        console.log('Pending backend import completed. Ceremony already finished.')
        return
      }

      console.log(`Pending backend import not completed: ${pendingResult.skippedReason ?? 'unknown'}`)
    }
  }

  const node = new TrusteeNode({
    relayUrl,
      ceremonyId,
      protocolElectionId,
    trusteeId,
    trusteeIndex,
    threshold,
    trusteeCount,
    sourceIp,
    store,
    backendArtifactPublisher,
  })

  const result = await node.run()

  console.log('\n=== TRUSTEE CEREMONY RESULT ===')
  console.log(`Joint Public Key: ${result.publicArtifact.tallyPublicKey}`)
  console.log(`Artifact Hash:    ${result.publicArtifact.artifactHash}`)
  console.log(`Transcript Hash:  ${result.publicArtifact.transcriptHash}`)
  if (result.publicArtifactPath) {
    console.log(`Public Artifact:  ${result.publicArtifactPath}`)
  }
  if (result.localSecretArtifactPath) {
    console.log(`Local Secret:     ${result.localSecretArtifactPath}`)
  }
  if (result.backendImport) {
    if (result.backendImport.status === 'imported') {
      console.log(`Backend Import:   OK (${result.backendImport.targetPath})`)
    } else {
      console.log(`Backend Import:   skipped (${result.backendImport.skippedReason})`)
    }
  }

  console.log('\nDone. Secrets stored locally.')
}

main().catch((error) => {
  console.error('Fatal error:', error)
  process.exit(1)
})

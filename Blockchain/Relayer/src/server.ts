import { createApp } from './app.js'
import { loadEnv, reloadEnvFile } from './config/env.js'
import { RelayerError } from './domain/errors.js'
import type { ChainConfig } from './domain/types.js'
import { BackendElectionClient } from './services/backend-election-client.service.js'
import { ChainRuntimeManager, type ChainRuntimeManagerLogger } from './services/chain-runtime-manager.service.js'
import { ConfirmationWatcher } from './services/confirmation-watcher.service.js'
import { getCryptoCoreRuntime } from './services/crypto-core-loader.service.js'
import { ElectionResolverService } from './services/election-resolver.service.js'
import { PostgresVoteIntentStore } from './services/postgres-vote-intent-store.service.js'
import { ReceiptService } from './services/receipt.service.js'
import { RelayerRegistryService } from './services/relayer-registry.service.js'
import { EnvSecretResolver } from './services/secret-resolver.service.js'
import { VoteOutboxWorker } from './services/vote-outbox-worker.service.js'
import { VoteRecoveryService } from './services/vote-recovery.service.js'
import { CastVote } from './use-cases/cast-vote.js'
import { GetVoteStatus } from './use-cases/get-vote-status.js'

function installProcessSafetyNets(): void {
  process.on('unhandledRejection', (reason) => {
    const message = reason instanceof Error ? reason.message : String(reason)
    console.warn(`[relayer] unhandled rejection (ignored): ${message}`)
  })
}

const logger: ChainRuntimeManagerLogger = {
  info: (message, extra) => {
    const suffix = extra ? ` ${JSON.stringify(extra)}` : ''
    console.log(`[relayer] ${message}${suffix}`)
  },
  warn: (message, extra) => {
    const suffix = extra ? ` ${JSON.stringify(extra)}` : ''
    console.warn(`[relayer] ${message}${suffix}`)
  },
  error: (message, extra) => {
    const suffix = extra ? ` ${JSON.stringify(extra)}` : ''
    console.error(`[relayer] ${message}${suffix}`)
  },
}

async function bootstrap(): Promise<void> {
  installProcessSafetyNets()
  const env = loadEnv()

  // ── Core services (boot-only wiring) ──────────────────────────────
  const registry = new RelayerRegistryService({ registryPath: env.registryPath })
  const secretResolver = new EnvSecretResolver()
  const voteStore = new PostgresVoteIntentStore({ databaseUrl: env.databaseUrl })
  await voteStore.initialize()
  const chainRuntimeManager = new ChainRuntimeManager(registry, secretResolver, logger, {
    workloadInspector: voteStore,
    lifecycleStore: voteStore,
  })

  const backendElectionClient = new BackendElectionClient({
    baseUrl: env.backendBaseUrl,
    apiKey: env.internalApiKey,
    callerService: 'relayer',
  })
  const electionResolver = new ElectionResolverService({
    electionConfigSource: backendElectionClient,
    registry,
  })

  // ── Build chain runtimes from registry on disk ────────────────────
  console.log(`[relayer] loading registry from ${env.registryPath}`)
  await chainRuntimeManager.initialize()
  const chains = chainRuntimeManager.snapshotAll()
  console.log(`[relayer] ${chains.length} chain(s) registered`)
  probeInitialChains(chainRuntimeManager)

  // ── Receipt service ───────────────────────────────────────────────
  const receiptService = new ReceiptService(env.receiptSigningKey)

  // ── Background workers ────────────────────────────────────────────
  const voteOutboxWorker = new VoteOutboxWorker(voteStore, chainRuntimeManager, logger)
  const confirmationWatcher = new ConfirmationWatcher(voteStore, chainRuntimeManager, logger)
  const voteRecovery = new VoteRecoveryService(voteStore, chainRuntimeManager, logger)

  // ── Use-cases ─────────────────────────────────────────────────────
  const castVote = new CastVote({
    electionResolver,
    voteStore,
    receiptService,
    logger: {
      phase: (name, durationMs, extra) => {
        const suffix = extra ? ` ${JSON.stringify(extra)}` : ''
        console.log(`[relayer] phase=${name} duration_ms=${durationMs}${suffix}`)
      },
    },
  })
  const getVoteStatus = new GetVoteStatus({ receiptService, voteStore })

  // ── Crypto warm-up ────────────────────────────────────────────────
  const warmStart = Date.now()
  try {
    await getCryptoCoreRuntime()
    console.log(`[relayer] crypto-core runtime ready (${Date.now() - warmStart} ms)`)
  } catch (error) {
    console.error('[relayer] failed to pre-warm crypto-core runtime:', error)
    throw error
  }

  // ── Start background workers ──────────────────────────────────────
  voteOutboxWorker.start()
  confirmationWatcher.start()
  voteRecovery.start()

  installShutdownHandler(() => {
    voteOutboxWorker.stop()
    confirmationWatcher.stop()
    voteRecovery.stop()
    chainRuntimeManager.destroy()
  })

  installHotReloadHandler({
    initialEnv: env,
    registry,
    chainRuntimeManager,
    electionResolver,
    backendElectionClient,
  })

  // ── HTTP ──────────────────────────────────────────────────────────
  const app = createApp({
    castVote,
    getVoteStatus,
    electionResolver,
    chainRuntimeManager,
    voteStore,
    env,
  })

  app.listen(env.port, () => {
    console.log(`[relayer] listening on port ${env.port}`)
  })
}

function probeInitialChains(chainRuntimeManager: ChainRuntimeManager): void {
  void (async () => {
    for (const chain of chainRuntimeManager.snapshotAll()) {
      const lease = chainRuntimeManager.inspectLease(chain.chainRef)
      if (!lease) continue
      try {
        const { client } = lease
        try {
          await client.verifyChainId()
          const reachable = await client.ping()
          if (reachable) {
            chainRuntimeManager.recordOperationalSuccess(chain.chainRef)
            console.log(`[relayer] chain=${chain.chainRef} RPC reachable signer=${chain.signerAddress}`)
          } else {
            chainRuntimeManager.recordOperationalFailure(chain.chainRef, 'initial RPC ping failed')
            console.warn(`[relayer] chain=${chain.chainRef} RPC unreachable; will retry on demand`)
          }
        } catch (error) {
          const message = error instanceof RelayerError
            ? error.publicMessage
            : error instanceof Error ? error.message : String(error)
          chainRuntimeManager.recordOperationalFailure(chain.chainRef, message)
          console.warn(`[relayer] chain=${chain.chainRef} initial probe failed: ${message}`)
        }
      } finally {
        lease.release()
      }
    }
  })().catch((error) => {
    const message = error instanceof RelayerError
      ? error.publicMessage
      : error instanceof Error ? error.message : String(error)
    console.warn(`[relayer] initial chain probe failed: ${message}`)
  })
}

// ── Shutdown ──────────────────────────────────────────────────────────

function installShutdownHandler(stopBackgroundWork: () => void): void {
  let stopped = false
  const stop = (signal: NodeJS.Signals): void => {
    if (stopped) return
    stopped = true
    stopBackgroundWork()
    console.log(`[relayer] stopped background workers after ${signal}`)
    process.exit(0)
  }

  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
}

// ── Hot reload ────────────────────────────────────────────────────────

interface HotReloadContext {
  initialEnv: ReturnType<typeof loadEnv>
  registry: RelayerRegistryService
  chainRuntimeManager: ChainRuntimeManager
  electionResolver: ElectionResolverService
  backendElectionClient: BackendElectionClient
}

/**
 * Wires SIGHUP as the single reload trigger — the standard UNIX
 * contract for "re-read your config without dropping traffic". Bursts
 * of signals collapse into at most one trailing reload so the process
 * does not pile up redundant reconfigurations.
 *
 * Hot reload is a structural reconciliation of the registry, not a
 * mutation of a singleton provider (plan §3, §8).
 */
function installHotReloadHandler(ctx: HotReloadContext): void {
  let currentEnv = ctx.initialEnv
  let reloadRequested = false
  let reloadRunning = false

  const runReloadLoop = async (): Promise<void> => {
    try {
      while (reloadRequested) {
        reloadRequested = false
        console.log('[relayer] reload=start reason=sighup')
        try {
          reloadEnvFile()
          const nextEnv = loadEnv()

          const drifted = findNonReloadableDrift(currentEnv, nextEnv)
          if (drifted.length > 0) {
            console.error(
              `[relayer] reload=rejected reason=non-reloadable-fields fields=${drifted.join(',')} `
              + 'Restart the process to pick up these changes.',
            )
            continue
          }

          // Re-point registry at (possibly) new path
          ctx.registry.reconfigure({ registryPath: nextEnv.registryPath })
          const chains = await ctx.registry.listChains()
          reloadEnvFile(getEnvSecretNames(chains))

          // Reconcile chain runtimes against updated registry
          const delta = await ctx.chainRuntimeManager.reloadRegistry()
          console.log(
            `[relayer] reload=applied chains_added=${delta.added.length} `
            + `chains_removed=${delta.removed.length} chains_disabled=${delta.disabled.length} `
            + `chains_enabled=${delta.enabled.length} chains_updated=${delta.updated.length}`,
          )

          // Invalidate election and bundle caches so stale data is not served
          ctx.backendElectionClient.invalidateCache()
          ctx.electionResolver.invalidateBundleCache()

          currentEnv = nextEnv
        } catch (error) {
          const message = error instanceof RelayerError
            ? error.publicMessage
            : error instanceof Error ? error.message : String(error)
          console.error(`[relayer] reload=failed error=${message}`)
        }
      }
    } finally {
      reloadRunning = false
    }
  }

  process.on('SIGHUP', () => {
    reloadRequested = true
    if (reloadRunning) return

    reloadRunning = true
    void runReloadLoop().catch((error) => {
      // Swallow: we never want a reload failure to unhandle-reject
      // and take the process down. Individual errors are already
      // logged above.
      console.error('[relayer] reload chain unexpected failure:', error)
    })
  })
}

function getEnvSecretNames(chains: readonly ChainConfig[]): string[] {
  const names: string[] = []
  for (const chain of chains) {
    const [scheme, target] = chain.relayerKeyRef.split(':', 2)
    if (scheme === 'env' && target) names.push(target)
  }
  return names
}

function findNonReloadableDrift(
  previous: ReturnType<typeof loadEnv>,
  next: ReturnType<typeof loadEnv>,
): string[] {
  const fields: string[] = []
  if (previous.port !== next.port) fields.push('PORT')
  if (previous.databaseUrl !== next.databaseUrl) fields.push('DATABASE_URL')
  if (previous.receiptSigningKey !== next.receiptSigningKey) fields.push('RELAYER_RECEIPT_SIGNING_KEY')
  if (previous.backendBaseUrl !== next.backendBaseUrl) fields.push('BACKEND_BASE_URL')
  return fields
}

void bootstrap().catch((error) => {
  if (error instanceof RelayerError) {
    console.error(`[relayer] failed to start (${error.code}): ${error.publicMessage}`)
  } else {
    console.error('[relayer] failed to start:', error)
  }
  process.exit(1)
})

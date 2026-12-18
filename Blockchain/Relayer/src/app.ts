import cors from 'cors'
import express, { type Express } from 'express'
import type { ChainRuntimeManager } from './services/chain-runtime-manager.service.js'
import type { VoteIntentStore } from './services/vote-intent-store.service.js'
import { createInternalRouter, createRouter, type RouterDependencies } from './http/routes.js'
import type { RelayerEnv } from './config/env.js'

export interface AppDependencies extends RouterDependencies {
  chainRuntimeManager: ChainRuntimeManager
  voteStore: VoteIntentStore
  env: RelayerEnv
}

export function createApp(deps: AppDependencies): Express {
  const app = express()
  app.use(cors(deps.env.corsOrigin ? { origin: deps.env.corsOrigin } : undefined))
  app.use(express.json({ limit: '1mb' }))

  /**
   * § 12 — /health: process is alive, always 200. Lightweight liveness probe.
   */
  app.get('/health', (_req, res) => {
    res.status(200).json({
      status: 'ok',
      service: 'relayer',
      timestamp: new Date().toISOString(),
    })
  })

  /**
   * § 12 — /ready: process is alive, DB is reachable and at least one
   * chain can still accept work. Election-level gates should use the
   * per-election readiness endpoint.
   */
  app.get('/ready', async (_req, res) => {
    const chains = deps.chainRuntimeManager.snapshotAll()
    let databaseReady = false
    let databaseError: string | null = null
    try {
      databaseReady = await deps.voteStore.isReady()
    } catch (error) {
      databaseError = error instanceof Error ? error.message : String(error)
    }

    const operationalChains = chains.filter((chain) => chain.status === 'up' || chain.status === 'degraded').length
    const ready = databaseReady && operationalChains > 0
    res.status(ready ? 200 : 503).json({
      ready,
      databaseReady,
      databaseError,
      chains: chains.length,
      operationalChains,
      timestamp: new Date().toISOString(),
    })
  })

  app.use('/api', createRouter(deps))
  app.use('/internal/v1', createInternalRouter({
    chainRuntimeManager: deps.chainRuntimeManager,
    voteStore: deps.voteStore,
    internalApiKey: deps.env.internalApiKey,
  }))

  return app
}

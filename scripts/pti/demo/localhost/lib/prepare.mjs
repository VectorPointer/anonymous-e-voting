// Core prepare logic: create run directory, generate config, write manifest.
// Shared between the `prepare` CLI command and the `run` orchestrator so
// neither has to spawn the other and parse its stdout.

import { loadScenario } from './scenario.mjs'
import { newRunId, runDirFor, ensureDir, initialManifest, writeManifest } from './manifest.mjs'
import { generateConfig } from './config-gen.mjs'

export function prepare({ repoRoot, scenarioName, runId: requestedRunId = null }) {
  const scenario = loadScenario(repoRoot, scenarioName)
  const runId = requestedRunId ?? newRunId()
  const runDir = runDirFor(repoRoot, runId)
  ensureDir(runDir)
  writeManifest(runDir, initialManifest({ runId, repoRoot, scenario }))
  const configFile = generateConfig({ repoRoot, runDir, scenario })
  return { runId, runDir, configFile, scenario }
}

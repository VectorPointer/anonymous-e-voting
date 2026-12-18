// Iterates step modules in order. Each step is checked immediately before it
// runs so that state produced by earlier steps is visible to later checks.

import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { existsSync, mkdirSync, createWriteStream } from 'node:fs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const STEPS_DIR = path.resolve(HERE, '..', 'steps')

export const STEP_ORDER = [
  'setup-workspace',
  'start-services',
  'create-election',
  'dkg',
  'seed-voters',
  'freeze-census',
  'deploy-chain',
  'open-voting',
  'cast-vote',
  'close-election',
  'tally',
  'archive',
]

export async function loadStep(name) {
  const file = path.join(STEPS_DIR, `${name}.mjs`)
  if (!existsSync(file)) throw new Error(`step module missing: ${file}`)
  const mod = await import(file)
  if (!mod.meta || !mod.check || !mod.run) {
    throw new Error(`step ${name} must export meta, check, run`)
  }
  return mod
}

function makeStepLog(runDir, stepName) {
  const logDir = path.join(runDir, 'logs')
  mkdirSync(logDir, { recursive: true })
  const file = path.join(logDir, `${stepName}.log`)
  const stream = createWriteStream(file, { flags: 'a' })
  const write = (lvl, msg) => stream.write(`[${new Date().toISOString()}] ${lvl} ${msg}\n`)
  return {
    file,
    stream,
    info: (m) => write('INFO', m),
    warn: (m) => write('WARN', m),
    error: (m) => write('ERROR', m),
    writeRaw: (chunk) => stream.write(chunk),
  }
}

function closeStepLog(stepLog) {
  return new Promise((resolve, reject) => {
    stepLog.stream.once('error', reject)
    stepLog.stream.end(resolve)
  })
}

export async function runSteps({ steps, ctxBase, log }) {
  for (const name of steps) {
    const mod = await loadStep(name)

    // Check prerequisites right before executing this step so that state
    // written by earlier steps (e.g. electionId) is already in the manifest.
    let checkRes
    try {
      checkRes = await mod.check(ctxBase)
    } catch (e) {
      return { ok: false, phase: 'check', failedStep: name, reason: e.message }
    }
    if (!checkRes || checkRes.ok !== true) {
      return { ok: false, phase: 'check', failedStep: name, reason: checkRes?.reason ?? 'check returned not-ok' }
    }

    const stepLog = makeStepLog(ctxBase.runDir, name)
    const ctx = { ...ctxBase, log: stepLog }
    const startedAt = new Date().toISOString()
    const t0 = Date.now()
    log.info(`▶ ${name}`)
    try {
      await mod.run(process.argv.slice(2), ctx)
      await closeStepLog(stepLog)
      ctxBase.manifest.record({
        'steps:append': {
          name,
          result: 'ok',
          startedAt,
          durationMs: Date.now() - t0,
          logFile: path.relative(ctxBase.runDir, stepLog.file),
        },
      })
      log.ok ? log.ok(`✓ ${name}`) : log.info(`✓ ${name}`)
    } catch (e) {
      stepLog.error(e.stack || e.message)
      await closeStepLog(stepLog)
      const resumeCommand = `npm run pti -- demo localhost ${name} --run-id ${ctxBase.runId}`
      ctxBase.manifest.record({
        'steps:append': {
          name,
          result: 'failed',
          startedAt,
          durationMs: Date.now() - t0,
          error: e.message,
          logFile: path.relative(ctxBase.runDir, stepLog.file),
          resumeCommand,
        },
      })
      return { ok: false, phase: 'run', failedStep: name, error: e.message, logFile: stepLog.file, resumeCommand }
    }
  }

  return { ok: true }
}

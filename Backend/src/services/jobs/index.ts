import { logger } from '../../lib/logger.js'
import { JobOrchestrator } from './job-orchestrator.js'
import { LocalProcessRunner } from './local-process-runner.js'
import type { JobRunner } from './types.js'

export * from './types.js'
export { jobRepository } from './job-repository.js'
export { JobOrchestrator } from './job-orchestrator.js'
export { LocalProcessRunner } from './local-process-runner.js'

async function selectRunner(): Promise<JobRunner> {
  const kind = process.env.JOB_RUNNER ?? 'local'
  if (kind === 'k8s') {
    logger.info('Selecting K8sJobRunner')
    const mod = await import('./k8s-job-runner.js')
    return new mod.K8sJobRunner()
  }
  logger.info('Selecting LocalProcessRunner')
  return new LocalProcessRunner()
}

let orchestrator: JobOrchestrator | null = null

export async function startJobOrchestrator(): Promise<JobOrchestrator> {
  if (orchestrator) return orchestrator
  const runner = await selectRunner()
  orchestrator = new JobOrchestrator(runner)
  if (process.env.JOBS_DISABLED === 'true') {
    logger.warn('Job orchestrator disabled (JOBS_DISABLED=true)')
  } else {
    orchestrator.start()
  }
  return orchestrator
}

export function getOrchestrator(): JobOrchestrator | null {
  return orchestrator
}

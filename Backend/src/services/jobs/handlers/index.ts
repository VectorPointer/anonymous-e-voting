import type { JobKind } from '../../../db/schema/index.js'
import type { JobHandler } from '../types.js'
import { deployContractHandler } from './deploy-contract.handler.js'
import { publishTallyHandler } from './publish-tally.handler.js'

const registry = new Map<JobKind, JobHandler>([
  [deployContractHandler.kind, deployContractHandler],
  [publishTallyHandler.kind, publishTallyHandler],
])

export function getJobHandler(kind: JobKind): JobHandler {
  const handler = registry.get(kind)
  if (!handler) throw new Error(`No handler registered for job kind: ${kind}`)
  return handler
}

export { deployContractHandler, publishTallyHandler }

import { existsSync } from 'node:fs'
import path from 'node:path'
import { eq } from 'drizzle-orm'
import { db } from '../../../db/client.js'
import { elections } from '../../../db/schema/index.js'
import { env } from '../../../config/env.js'
import { BadRequestError, NotFoundError } from '../../../lib/errors.js'
import type { PublicJob } from '../job-repository.js'
import type { ExecutionSpec, JobHandler } from '../types.js'
import { JobExecutionError } from '../types.js'
import { DEVOPS_ROOT, defaultDeploymentOutputPath } from '../workspace.js'

export interface PublishTallyResult extends Record<string, unknown> {
  portalElectionId: string
  tallyId: string | null
  resultHash: string | null
}

/**
 * PUBLISH_TALLY handler.
 *
 * Idempotency: if the election already has results persisted, we short-circuit.
 * Otherwise, invoke the tally script which in turn imports the signed result
 * into the backend via the internal DKG import endpoint.
 */
export class PublishTallyHandler implements JobHandler<PublishTallyResult> {
  readonly kind = 'PUBLISH_TALLY' as const

  async checkPreconditions(job: PublicJob): Promise<void> {
    const [row] = await db
      .select({
        state: elections.state,
        tier: elections.tier,
      })
      .from(elections)
      .where(eq(elections.id, job.portalElectionId))
      .limit(1)

    if (!row) throw new NotFoundError('Election')

    if (row.tier !== 'free') {
      throw new BadRequestError(
        `Automated tally is only supported for free-tier elections. For ${row.tier} elections, run isego/open-tally.sh and external/join-tally.sh manually — the result is imported to the backend when trustees finish.`,
        'PRECONDITIONS_NOT_MET',
      )
    }

    if (!['TALLYING', 'CLOSED'].includes(row.state)) {
      throw new BadRequestError(
        `Election must be in TALLYING or CLOSED state to publish tally (current: ${row.state})`,
        'PRECONDITIONS_NOT_MET',
      )
    }

    const deploymentPath = defaultDeploymentOutputPath(job.portalElectionId)
    if (!existsSync(deploymentPath)) {
      throw new BadRequestError(
        'Contract has not been deployed for this election (deployment artifact missing)',
        'PRECONDITIONS_NOT_MET',
      )
    }
  }

  async plan(job: PublicJob): Promise<ExecutionSpec | { skip: true, result: PublishTallyResult }> {
    const [row] = await db
      .select({ state: elections.state, results: elections.results })
      .from(elections)
      .where(eq(elections.id, job.portalElectionId))
      .limit(1)

    if (row?.state === 'CLOSED' && row.results) {
      return {
        skip: true,
        result: {
          portalElectionId: job.portalElectionId,
          tallyId: null,
          resultHash: null,
        },
      }
    }

    const script = path.join(DEVOPS_ROOT, 'Ceremonies', 'run-tally.sh')
    if (!existsSync(script)) {
      throw new JobExecutionError(`Tally script not found at ${script}`)
    }

    return {
      command: 'bash',
      args: [script, '--portal-election-id', job.portalElectionId],
      env: {
        INTERNAL_API_KEY: env.INTERNAL_API_KEY,
        BACKEND_BASE_URL: `http://127.0.0.1:${env.PORT}`,
        BESU_RPC_URL: env.BESU_RPC_URL,
      },
      timeoutMs: 15 * 60_000,
    }
  }

  async finalize(job: PublicJob): Promise<PublishTallyResult> {
    const [row] = await db
      .select({ state: elections.state, results: elections.results })
      .from(elections)
      .where(eq(elections.id, job.portalElectionId))
      .limit(1)

    if (!row?.results) {
      throw new JobExecutionError(
        'Tally script exited successfully but no results were imported into the backend',
      )
    }

    return {
      portalElectionId: job.portalElectionId,
      tallyId: null,
      resultHash: null,
    }
  }
}

export const publishTallyHandler = new PublishTallyHandler()

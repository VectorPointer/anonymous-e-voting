import { existsSync } from 'node:fs'
import path from 'node:path'
import { eq } from 'drizzle-orm'
import { db } from '../../../db/client.js'
import { elections } from '../../../db/schema/index.js'
import { deriveProtocolElectionId } from '../../../../../Shared/crypto/hex.js'
import { BadRequestError, NotFoundError } from '../../../lib/errors.js'
import { electionsService } from '../../elections.service.js'
import type { ElectionArtifactsConfig, OnChainElectionState } from '../../../types/index.js'
import type { PublicJob } from '../job-repository.js'
import type { ExecutionSpec, JobHandler } from '../types.js'
import { JobExecutionError } from '../types.js'
import { DEVOPS_ROOT, defaultDeploymentOutputPath, electionArtifactsDir } from '../workspace.js'

export interface DeployContractResult extends Record<string, unknown> {
  portalElectionId: string
  protocolElectionId: string
  contractAddress: string
  deploymentPath: string
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
}

/**
 * DEPLOY_CONTRACT handler.
 *
 * Idempotency: if a deployment JSON already exists for this election AND
 * the backend already has a registered contract address, we short-circuit
 * the job instead of re-deploying.
 */
export class DeployContractHandler implements JobHandler<DeployContractResult> {
  readonly kind = 'DEPLOY_CONTRACT' as const

  async checkPreconditions(job: PublicJob): Promise<void> {
    const [row] = await db
      .select({
        id: elections.id,
        state: elections.state,
        tier: elections.tier,
        merkleRoot: elections.merkleRoot,
        snapshotHash: elections.snapshotHash,
        options: elections.options,
      })
      .from(elections)
      .where(eq(elections.id, job.portalElectionId))
      .limit(1)

    if (!row) throw new NotFoundError('Election')

    if (row.tier !== 'free') {
      throw new BadRequestError(
        `Automated deployment is not supported for ${row.tier} elections. Use the contract import API instead.`,
        'PRECONDITIONS_NOT_MET',
      )
    }
    if (row.state !== 'REGISTRATION') {
      throw new BadRequestError(
        `Election must be in REGISTRATION to deploy contract (current: ${row.state})`,
        'PRECONDITIONS_NOT_MET',
      )
    }
    if (!row.merkleRoot || !row.snapshotHash) {
      throw new BadRequestError(
        'Election census must be frozen (merkleRoot or snapshotHash missing) before deploying contract',
        'PRECONDITIONS_NOT_MET',
      )
    }

    const dkgBundle = path.join(
      electionArtifactsDir(row.id),
      'crypto-core',
      'vote-keys.bundle',
    )
    if (!existsSync(dkgBundle)) {
      throw new BadRequestError(
        'DKG artifact has not been imported yet (vote-keys.bundle missing)',
        'PRECONDITIONS_NOT_MET',
      )
    }
  }

  async plan(job: PublicJob): Promise<ExecutionSpec | { skip: true, result: DeployContractResult }> {
    const deploymentPath = defaultDeploymentOutputPath(job.portalElectionId)
    const [row] = await db
      .select({
        onChainState: elections.onChainState,
      })
      .from(elections)
      .where(eq(elections.id, job.portalElectionId))
      .limit(1)

    if (!row) throw new JobExecutionError('Election disappeared while job was running')

    const onChainState = row.onChainState as OnChainElectionState | null
    if (existsSync(deploymentPath) && onChainState) {
      return {
        skip: true,
        result: {
          portalElectionId: job.portalElectionId,
          protocolElectionId: deriveProtocolElectionId(job.portalElectionId),
          contractAddress: onChainState.electionContract,
          deploymentPath,
        },
      }
    }

    const script = path.join(DEVOPS_ROOT, 'Blockchain-VPN', 'deploy-vote-stack.sh')
    if (!existsSync(script)) {
      throw new JobExecutionError(`Deployment script not found at ${script}`)
    }

    return {
      command: 'bash',
      args: [script, '--portal-election-id', job.portalElectionId, '--skip-besu'],
      env: {
        DEPLOYMENT_OUTPUT: deploymentPath,
      },
      resultArtifactPath: deploymentPath,
      timeoutMs: 10 * 60_000,
    }
  }

  async finalize(job: PublicJob, artifact: Record<string, unknown> | null): Promise<DeployContractResult> {
    if (!artifact) throw new JobExecutionError('Deployment artifact missing; no result to store')

    const address = String(
      artifact.votingContractAddress ?? artifact.contractAddress ?? '',
    ).trim()
    if (!address || !/^0x[0-9a-fA-F]{40}$/.test(address)) {
      throw new JobExecutionError(
        `Deployment artifact does not contain a valid contract address (got: ${String(artifact.votingContractAddress)})`,
      )
    }

    const verifierContract = String(artifact.verifierAddress ?? '').trim()
    if (!verifierContract || !/^0x[0-9a-fA-F]{40}$/.test(verifierContract)) {
      throw new JobExecutionError(
        `Deployment artifact does not contain a valid verifierAddress (got: ${String(artifact.verifierAddress)})`,
      )
    }

    const [row] = await db
      .select({
        id: elections.id,
        merkleRoot: elections.merkleRoot,
        snapshotHash: elections.snapshotHash,
        artifactsConfig: elections.artifactsConfig,
      })
      .from(elections)
      .where(eq(elections.id, job.portalElectionId))
      .limit(1)

    if (!row?.merkleRoot || !row?.snapshotHash) {
      throw new JobExecutionError(
        'Election lost its frozen census anchors (merkleRoot/snapshotHash) between plan and finalize.',
      )
    }

    const votingContractDeployment = asRecord(artifact.votingContractDeployment)
    const blockNumber = Number(votingContractDeployment?.blockNumber ?? artifact.blockNumber)
    const blockHash = String(votingContractDeployment?.blockHash ?? artifact.blockHash ?? '')
    const txHash = String(votingContractDeployment?.txHash ?? artifact.txHash ?? '')
    const chainId = String(artifact.chainId ?? '')
    const chainRef = String(artifact.chainRef ?? job.payload?.chainRef ?? '')
    const deployer = String(artifact.deployer ?? '')
    const verifierKind = typeof artifact.verifierKind === 'string' ? artifact.verifierKind : null

    if (!Number.isInteger(blockNumber) || blockNumber < 0 || !blockHash || !txHash || !chainRef || !chainId || !deployer) {
      throw new JobExecutionError(
        'Deployment artifact is missing chainRef, chainId, deployment block/tx metadata, or deployer.',
      )
    }

    const currentArtifacts = row.artifactsConfig as ElectionArtifactsConfig | null
    if (!currentArtifacts || currentArtifacts.status !== 'ready') {
      throw new JobExecutionError('Election artifacts are not ready; refusing to import deployed contracts')
    }

    const deploymentPath = defaultDeploymentOutputPath(job.portalElectionId)

    await electionsService.importDeployedContracts(job.portalElectionId, {
      chainRef,
      electionContract: address,
      verifierContract,
      chainId,
      blockNumber,
      blockHash,
      txHash,
      deployer,
      verifierKind,
      importedBy: 'deploy-contract-job',
    })

    return {
      portalElectionId: job.portalElectionId,
      protocolElectionId: deriveProtocolElectionId(job.portalElectionId),
      contractAddress: address,
      deploymentPath,
    }
  }
}

export const deployContractHandler = new DeployContractHandler()

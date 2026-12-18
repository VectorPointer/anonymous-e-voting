import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { AbstractInternalClient } from '../../../../internal-api/client.js'
import type {
  InternalElectionState,
  RelayerChainDrainResponse,
  RelayerChainLifecycleResponse,
} from '../../../../internal-api/contracts.js'
import { internalRoutes } from '../../../../internal-api/routes.js'
import type { Apply, ApplyContext, ApplyResult } from '../op-runner.ts'
import { ApplyError, ValidationError } from '../../core/errors.ts'
import { envValue, envValueOr } from '../../core/env-file.ts'
import { CANONICAL_BESU_NODE_ROLES, parseBlockchainConfig } from '../../domain/blockchain/config.ts'

const DEFAULT_DRAIN_TIMEOUT_MS = 120_000
const DEFAULT_DRAIN_POLL_MS = 2_000

class LifecycleInternalClient extends AbstractInternalClient {
  async electionState(portalElectionId: string): Promise<InternalElectionState> {
    const response = await this.get<InternalElectionState>(internalRoutes.v1.electionState(portalElectionId))
    if (!response) throw new ApplyError(`Backend state for election ${portalElectionId} returned no content`)
    return response
  }

  async relayerDrain(chainRef: string): Promise<RelayerChainDrainResponse> {
    const response = await this.get<RelayerChainDrainResponse>(internalRoutes.v1.relayerChainDrain(chainRef))
    if (!response) throw new ApplyError(`Relayer drain for chain ${chainRef} returned no content`)
    return response
  }

  async relayerDisable(chainRef: string): Promise<RelayerChainLifecycleResponse> {
    return this.post<RelayerChainLifecycleResponse>(internalRoutes.v1.relayerChainDisable(chainRef), {
      reason: 'election closed',
    })
  }
}

function requireInternalApiKey(ctx: ApplyContext): string {
  return envValue(ctx.config.env, 'INTERNAL_API_KEY')
}

function electionId(ctx: ApplyContext, command: string): string {
  const id = ctx.flags.confirmTokens['election-id'] ?? ''
  if (!id) throw new ValidationError(`${command} requires --confirm-election-id <portalElectionId>`)
  return id
}

function backendClient(ctx: ApplyContext): LifecycleInternalClient {
  return new LifecycleInternalClient({
    baseUrl: envValue(ctx.config.env, 'BACKEND_BASE_URL'),
    apiKey: requireInternalApiKey(ctx),
    callerService: 'pti-blockchain-lifecycle',
  })
}

function relayerClient(ctx: ApplyContext): LifecycleInternalClient {
  return new LifecycleInternalClient({
    baseUrl: envValue(ctx.config.env, 'RELAYER_ADMIN_URL'),
    apiKey: requireInternalApiKey(ctx),
    callerService: 'pti-blockchain-lifecycle',
  })
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
  })
  if (!response.ok) throw new ApplyError(`${url} failed: HTTP ${response.status}`)
  return await response.json() as T
}

function parsePositiveInt(raw: string, label: string): number {
  const parsed = Number(raw)
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new ValidationError(`${label} must be a positive integer, got "${raw}"`)
  }
  return parsed
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export const applyCloseElectionChain: Apply = async (ctx): Promise<ApplyResult> => {
  const portalElectionId = electionId(ctx, 'close-election-chain')
  const cfg = parseBlockchainConfig(ctx.config.env, ctx.mode, portalElectionId)
  const state = await backendClient(ctx).electionState(portalElectionId)
  if (state.state !== 'TALLYING' && state.state !== 'CLOSED') {
    throw new ApplyError(`Election must be TALLYING or CLOSED before closing chain writes (current: ${state.state})`)
  }

  const timeoutMs = parsePositiveInt(
    envValueOr(ctx.config.env, 'CHAIN_DRAIN_TIMEOUT_MS', String(DEFAULT_DRAIN_TIMEOUT_MS)),
    'CHAIN_DRAIN_TIMEOUT_MS',
  )
  const pollMs = parsePositiveInt(
    envValueOr(ctx.config.env, 'CHAIN_DRAIN_POLL_MS', String(DEFAULT_DRAIN_POLL_MS)),
    'CHAIN_DRAIN_POLL_MS',
  )
  const deadline = Date.now() + timeoutMs
  let lastActive = -1
  const relayer = relayerClient(ctx)

  while (Date.now() <= deadline) {
    const drain = await relayer.relayerDrain(cfg.chainRef)
    lastActive = drain.workload.active
    if (drain.drained) {
      await relayer.relayerDisable(cfg.chainRef)
      return { summary: { chainRef: cfg.chainRef, state: 'VOTING_CLOSED_READ_ONLY', drained: true } }
    }
    await sleep(pollMs)
  }

  throw new ApplyError(`Relayer outbox did not drain for ${cfg.chainRef} within ${timeoutMs}ms (active=${lastActive})`)
}

async function readRpcFinalBlock(ctx: ApplyContext): Promise<unknown> {
  return postJson<unknown>(envValue(ctx.config.env, 'RPC_URL'), {
    jsonrpc: '2.0',
    method: 'eth_blockNumber',
    params: [],
    id: 1,
  })
}

function copyTextIfExists(ctx: ApplyContext, source: string, target: string): void {
  if (!ctx.fs.exists(source)) return
  ctx.fs.writeText(target, ctx.fs.readText(source))
}

function runChecked(ctx: ApplyContext, command: string, args: readonly string[], label: string): void {
  const result = ctx.process.run(command, args, { stdio: 'pipe' })
  if (result.exitCode !== 0) {
    throw new ApplyError(`${label} failed: ${result.stderr || result.stdout || `exit ${result.exitCode}`}`)
  }
}

function writeDockerLog(ctx: ApplyContext, containerName: string, target: string): void {
  const result = ctx.process.run('docker', ['logs', containerName], { stdio: 'pipe' })
  const content = result.exitCode === 0
    ? result.stdout ?? ''
    : `container logs unavailable for ${containerName}: ${result.stderr ?? `exit ${result.exitCode}`}
`
  ctx.fs.writeText(target, content)
}

function stopContainer(ctx: ApplyContext, containerName: string): void {
  const inspect = ctx.process.run('docker', ['inspect', containerName], { stdio: 'pipe' })
  if (inspect.exitCode !== 0) return
  runChecked(ctx, 'docker', ['rm', '-f', containerName], `stop ${containerName}`)
}

function listArchiveFiles(root: string): readonly string[] {
  const files: string[] = []

  function visit(dir: string, prefix: string): void {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name
      if (relative === 'checksums.sha256' || relative === 'audit-package.tar.gz') continue
      const absolute = path.join(dir, entry.name)
      if (entry.isDirectory()) visit(absolute, relative)
      else if (entry.isFile()) files.push(relative)
    }
  }

  visit(root, '')
  return files.sort()
}

function writeChecksums(ctx: ApplyContext, archiveDir: string): void {
  const lines = listArchiveFiles(archiveDir).map((relative) => {
    const hash = createHash('sha256').update(readFileSync(path.join(archiveDir, relative))).digest('hex')
    return `${hash}  ${relative}`
  })
  ctx.fs.writeText(path.join(archiveDir, 'checksums.sha256'), `${lines.join('\n')}\n`)
}

export const applyFinalizeElectionChain: Apply = async (ctx): Promise<ApplyResult> => {
  const portalElectionId = electionId(ctx, 'finalize-election-chain')
  const cfg = parseBlockchainConfig(ctx.config.env, ctx.mode, portalElectionId)
  const state = await backendClient(ctx).electionState(portalElectionId)
  if (state.state !== 'CLOSED') {
    throw new ApplyError(`Election must be CLOSED before finalizing chain (current: ${state.state})`)
  }

  const archiveRoot = envValueOr(ctx.config.env, 'ARCHIVE_DIR', '.local/archive')
  const archiveDir = path.resolve(ctx.repoRoot, archiveRoot, portalElectionId)
  const tarPath = path.resolve(ctx.repoRoot, archiveRoot, `${portalElectionId}-audit-package.tar.gz`)
  const logsDir = path.join(archiveDir, 'logs')
  ctx.fs.ensureDir(logsDir)

  for (const name of ['manifest.json', 'election-manifest.json', 'genesis.json', 'static-nodes.json', 'validators.json']) {
    copyTextIfExists(ctx, path.join(cfg.chainDataDir, name), path.join(archiveDir, name))
  }

  const finalBlock = await readRpcFinalBlock(ctx)
  ctx.fs.writeText(path.join(archiveDir, 'last-block-number.json'), `${JSON.stringify(finalBlock, null, 2)}\n`)

  for (const role of cfg.nodeRoles) {
    writeDockerLog(ctx, `besu-${cfg.chainRef}-${role}`, path.join(logsDir, `${role}.log`))
  }

  const archivedAt = ctx.clock.nowIso()
  for (const role of CANONICAL_BESU_NODE_ROLES) {
    stopContainer(ctx, `besu-${cfg.chainRef}-${role}`)
  }

  ctx.fs.writeText(path.join(archiveDir, 'chain-lifecycle.json'), `${JSON.stringify({
    portalElectionId,
    chainRef: cfg.chainRef,
    chainId: cfg.chainId,
    state: 'STOPPED',
    archivedAt,
    stoppedAt: ctx.clock.nowIso(),
    nodeRoles: cfg.nodeRoles,
  }, null, 2)}\n`)

  writeChecksums(ctx, archiveDir)
  runChecked(ctx, 'tar', [
    '--sort=name',
    '--mtime=@0',
    '--owner=0',
    '--group=0',
    '--numeric-owner',
    '-czf',
    tarPath,
    '-C',
    archiveDir,
    '.',
  ], 'archive tarball')

  return { summary: { chainRef: cfg.chainRef, state: 'STOPPED', archive: tarPath } }
}

export const applyPurgeElection: Apply = async (ctx): Promise<ApplyResult> => {
  const portalElectionId = electionId(ctx, 'purge-election')
  const cfg = parseBlockchainConfig(ctx.config.env, ctx.mode, portalElectionId)
  const archiveRoot = envValueOr(ctx.config.env, 'ARCHIVE_DIR', '.local/archive')
  const archiveTar = path.resolve(ctx.repoRoot, archiveRoot, `${portalElectionId}-audit-package.tar.gz`)
  if (!ctx.fs.exists(archiveTar)) {
    throw new ApplyError(`Cannot purge ${cfg.chainRef}: verified archive is missing at ${archiveTar}`)
  }

  const allowedRoot = path.resolve(cfg.besuDataDir, 'chains')
  const target = path.resolve(cfg.chainDataDir)
  if (!target.startsWith(`${allowedRoot}${path.sep}`)) {
    throw new ApplyError(`Refusing to purge outside Besu chains directory: ${target}`)
  }

  ctx.fs.removeRecursive(target)
  return { summary: { chainRef: cfg.chainRef, state: 'PURGED', purgedPath: target } }
}

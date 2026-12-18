#!/usr/bin/env node

import { spawn } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { performance } from 'node:perf_hooks'
import { randomBytes } from 'node:crypto'
import { Contract, JsonRpcProvider, Wallet, parseEther } from 'ethers'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const BENCHMARKS_DIR = __dirname
const BLOCKCHAIN_VPN_DIR = path.resolve(BENCHMARKS_DIR, '..')
const BLOCKCHAIN_DIR = path.resolve(BLOCKCHAIN_VPN_DIR, '..')
const WORKSPACE_ROOT = path.resolve(BLOCKCHAIN_DIR, '..')
const CONFIG_DEV_ENV = path.join(BLOCKCHAIN_VPN_DIR, 'config', 'dev.env')
const BESU_NETWORK_SCRIPT = path.join(BLOCKCHAIN_VPN_DIR, 'besu-network.sh')
const DEPLOY_LOCALHOST_SCRIPT = path.join(WORKSPACE_ROOT, 'Circuit-ZK', 'scripts', 'deploy-localhost.js')
const DEFAULT_OUTPUT_ROOT = path.join(BLOCKCHAIN_DIR, '.cache', 'besu-benchmarks')
const DEFAULT_RPC_TIMEOUT_MS = 120_000
const DEFAULT_GAS_PRICE = 1000n
const DEFAULT_CONTAINER_MEMORY_LIMIT = '768m'
const DEFAULT_CONTAINER_PIDS_LIMIT = '256'
const DEFAULT_MULTI_NETWORK_MEMORY_FRACTION = 0.7
const VALIDATORS_PER_NETWORK = 5
const BJJ_PRIME = BigInt('21888242871839275222246405745257275088548364400416034343698204186575808495617')
const BJJ_D = BigInt('9706598848417545097372247223557719406784115219466060233080913168975159366771')
const BJJ_SUBGROUP_ORDER = BigInt('2736030358979909402780800718157159386076813972158567259200215660948447373041')
const PRACTICAL_BLOCK_GAS_LIMIT_MAX = 100_000_000n
const NETWORK_INDEX_BASES = {
  rpcBaseline: 10,
  transferSweep: 20,
  contractDeploy: 30,
  contractVote: 40,
  contractTally: 50,
  multiNetwork: 60,
}

const METHOD_SET = [
  { name: 'web3_clientVersion', params: [] },
  { name: 'eth_blockNumber', params: [] },
  { name: 'net_peerCount', params: [] },
  { name: 'qbft_getValidatorsByBlockNumber', params: ['latest'] },
]

const MOCK_PROOF = {
  A: { X: 0n, Y: 0n },
  B: {
    X: [0n, 0n],
    Y: [0n, 0n],
  },
  C: { X: 0n, Y: 0n },
}

const MOCK_PROOF_TUPLE = [
  [0n, 0n],
  [
    [0n, 0n],
    [0n, 0n],
  ],
  [0n, 0n],
]

const VOTING_CONTRACT_ABI = [
  'function castVote(uint256[] publicInputs, ((uint256,uint256),(uint256[2],uint256[2]),(uint256,uint256)) proof)',
  'function submitPartialDecrypt(uint256 authIndex, uint256[] Dx, uint256[] Dy)',
  'function finalizeTally(uint256[] authIndices, uint256[] lagrangeCoeffs)',
  'function currentPhase() view returns (uint8)',
]

const PROFILES = {
  safe: {
    rpcBaseline: { iterations: 16, concurrencies: [1, 2] },
    transferSweep: { blockPeriods: [2], txCount: 8, concurrency: 2 },
    deployContracts: { candidateCounts: [1], repeats: 1 },
    contractVotes: { candidateCounts: [1], txCount: 4, concurrency: 1 },
    contractTally: { candidateCounts: [1], thresholds: [1] },
    multiNetwork: { counts: [1, 2, 3, 4, 5, 6, 7, 8], rpcChecksPerNetwork: 4 },
    maxRecommendedContainers: 5,
    minSystemMemoryMiB: 4096,
  },
  quick: {
    rpcBaseline: { iterations: 24, concurrencies: [1, 4] },
    transferSweep: { blockPeriods: [1, 2], txCount: 12, concurrency: 2 },
    deployContracts: { candidateCounts: [1, 5], repeats: 1 },
    contractVotes: { candidateCounts: [1, 5], txCount: 6, concurrency: 2 },
    contractTally: { candidateCounts: [1, 5], thresholds: [1, 2] },
    multiNetwork: { counts: [1, 2, 3, 4, 5, 6, 7, 8], rpcChecksPerNetwork: 6 },
    maxRecommendedContainers: 5,
    minSystemMemoryMiB: 6144,
  },
  full: {
    rpcBaseline: { iterations: 200, concurrencies: [1, 8, 32] },
    transferSweep: { blockPeriods: [1, 2, 4], txCount: 120, concurrency: 24 },
    deployContracts: { candidateCounts: [1, 5, 10], repeats: 2 },
    contractVotes: { candidateCounts: [1, 5, 10, 20], txCount: 40, concurrency: 12 },
    contractTally: { candidateCounts: [1, 5, 10], thresholds: [1, 2, 4] },
    multiNetwork: { counts: [1, 2, 3, 4, 5, 6, 7, 8], rpcChecksPerNetwork: 30 },
    maxRecommendedContainers: 15,
    minSystemMemoryMiB: 16384,
  },
}

function parseArgs(argv) {
  const options = {
    profile: 'safe',
    scenarios: [],
    outputDir: null,
    reuseNetwork: false,
    keepNetworks: false,
    list: false,
    allowHeavy: false,
    force: false,
  }

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--') {
      continue
    }
    switch (arg) {
      case '--profile':
        options.profile = argv[++index]
        break
      case '--scenario':
        options.scenarios.push(argv[++index])
        break
      case '--output-dir':
        options.outputDir = argv[++index]
        break
      case '--reuse-network':
        options.reuseNetwork = true
        break
      case '--keep-networks':
        options.keepNetworks = true
        break
      case '--list':
        options.list = true
        break
      case '--allow-heavy':
        options.allowHeavy = true
        break
      case '--force':
        options.force = true
        break
      case '--help':
      case '-h':
        printHelp()
        process.exit(0)
      default:
        throw new Error(`Unknown argument: ${arg}`)
    }
  }

  if (!(options.profile in PROFILES)) {
    throw new Error(`Unknown profile: ${options.profile}`)
  }

  return options
}

function printHelp() {
  console.log(`Usage: node Blockchain/Blockchain-VPN/benchmarks/run-besu-benchmarks.mjs [options]

Profiles:
  --profile safe|quick|full  Benchmark preset (default: safe)

Options:
  --scenario <name>        Run only one scenario. Repeatable.
  --output-dir <path>      Output directory for JSON/Markdown reports.
  --reuse-network          Reuse an already-running default local Besu network.
  --keep-networks          Do not clean up benchmark networks after finishing.
  --allow-heavy            Required for profile=full.
  --force                  Ignore local memory safety checks.
  --list                   Print available scenarios and exit.

Scenarios:
  rpc-baseline
  transfer-sweep
  contract-deploy
  contract-vote-scaling
  contract-tally-scaling
  multi-network-resources
`)
}

function formatIsoTimestamp(date = new Date()) {
  return date.toISOString().replace(/[:.]/g, '-')
}

async function ensureDir(dir) {
  await fs.mkdir(dir, { recursive: true })
}

async function writeJson(file, value) {
  await ensureDir(path.dirname(file))
  await fs.writeFile(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
}

async function writeText(file, value) {
  await ensureDir(path.dirname(file))
  await fs.writeFile(file, value, 'utf8')
}

function shellSafeEnv(env) {
  return {
    ...process.env,
    PATH: process.env.PATH,
    ...env,
  }
}

function applyRuntimeEnvOverrides(config) {
  return {
    ...config,
    BESU_DOCKER_MEMORY_LIMIT: process.env.BESU_DOCKER_MEMORY_LIMIT
      ?? config.BESU_DOCKER_MEMORY_LIMIT
      ?? DEFAULT_CONTAINER_MEMORY_LIMIT,
    BESU_DOCKER_PIDS_LIMIT: process.env.BESU_DOCKER_PIDS_LIMIT
      ?? config.BESU_DOCKER_PIDS_LIMIT
      ?? DEFAULT_CONTAINER_PIDS_LIMIT,
    ...(process.env.BESU_DOCKER_MEMORY_SWAP_LIMIT
      ? { BESU_DOCKER_MEMORY_SWAP_LIMIT: process.env.BESU_DOCKER_MEMORY_SWAP_LIMIT }
      : (config.BESU_DOCKER_MEMORY_SWAP_LIMIT
          ? { BESU_DOCKER_MEMORY_SWAP_LIMIT: config.BESU_DOCKER_MEMORY_SWAP_LIMIT }
          : {})),
  }
}

function resolveConfigPathValue(basePath, value) {
  if (path.isAbsolute(value)) return value
  return path.resolve(WORKSPACE_ROOT, value)
}

function execCommand(command, args, {
  cwd = WORKSPACE_ROOT,
  env = {},
  capture = true,
  logPrefix = null,
} = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      env: shellSafeEnv(env),
      stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    })

    let stdout = ''
    let stderr = ''

    if (capture) {
      child.stdout?.on('data', (chunk) => {
        const text = String(chunk)
        stdout += text
        if (logPrefix) process.stdout.write(`${logPrefix}${text}`)
      })
      child.stderr?.on('data', (chunk) => {
        const text = String(chunk)
        stderr += text
        if (logPrefix) process.stderr.write(`${logPrefix}${text}`)
      })
    }

    child.on('error', reject)
    child.on('close', (code) => {
      if (code !== 0) {
        const error = new Error(`${command} ${args.join(' ')} failed with exit code ${code}`)
        error.stdout = stdout
        error.stderr = stderr
        reject(error)
        return
      }
      resolve({ stdout, stderr })
    })
  })
}

function parseEnvFile(text) {
  const result = {}
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    const separator = line.indexOf('=')
    if (separator === -1) continue
    const key = line.slice(0, separator).trim()
    const value = line.slice(separator + 1).trim()
    result[key] = value
  }
  return result
}

async function loadConfigTemplate(file) {
  return parseEnvFile(await fs.readFile(file, 'utf8'))
}

async function readSystemMemoryMiB() {
  try {
    const meminfo = await fs.readFile('/proc/meminfo', 'utf8')
    const match = meminfo.match(/^MemTotal:\s+(\d+)\s+kB$/m)
    if (!match) return null
    return Math.floor(Number.parseInt(match[1], 10) / 1024)
  } catch {
    return null
  }
}

async function readAvailableMemoryMiB() {
  try {
    const meminfo = await fs.readFile('/proc/meminfo', 'utf8')
    const match = meminfo.match(/^MemAvailable:\s+(\d+)\s+kB$/m)
    if (!match) return null
    return Math.floor(Number.parseInt(match[1], 10) / 1024)
  } catch {
    return null
  }
}

function serializeEnvFile(values) {
  return `${Object.entries(values).map(([key, value]) => `${key}=${value}`).join('\n')}\n`
}

function computePercentile(values, percentile) {
  if (values.length === 0) return null
  const sorted = [...values].sort((left, right) => left - right)
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((percentile / 100) * sorted.length) - 1))
  return sorted[index]
}

function modPrime(value) {
  const normalized = value % BJJ_PRIME
  return normalized >= 0n ? normalized : normalized + BJJ_PRIME
}

function bjjIdentity() {
  return { x: 0n, y: 1n }
}

function bjjIsIdentity(point) {
  return point.x === 0n && point.y === 1n
}

function bjjModPow(base, exponent, modulus) {
  let result = 1n
  let value = modPrime(base) % modulus
  let power = exponent
  while (power > 0n) {
    if ((power & 1n) === 1n) {
      result = (result * value) % modulus
    }
    power >>= 1n
    value = (value * value) % modulus
  }
  return result
}

function bjjModInverse(value) {
  return bjjModPow(value, BJJ_PRIME - 2n, BJJ_PRIME)
}

function bjjAdd(left, right) {
  if (bjjIsIdentity(left)) return right
  if (bjjIsIdentity(right)) return left

  const x1x2 = (left.x * right.x) % BJJ_PRIME
  const y1y2 = (left.y * right.y) % BJJ_PRIME
  const dx1x2y1y2 = (BJJ_D * x1x2 % BJJ_PRIME) * y1y2 % BJJ_PRIME

  const xNum = modPrime((left.x * right.y) + (left.y * right.x))
  const xDen = modPrime(1n + dx1x2y1y2)

  const yNum = modPrime(y1y2 - x1x2)
  const yDen = modPrime(1n - dx1x2y1y2)

  return {
    x: xNum * bjjModInverse(xDen) % BJJ_PRIME,
    y: yNum * bjjModInverse(yDen) % BJJ_PRIME,
  }
}

function bjjScalarMul(point, scalar) {
  let result = bjjIdentity()
  let current = point
  let value = scalar
  while (value > 0n) {
    if ((value & 1n) === 1n) {
      result = bjjAdd(result, current)
    }
    current = bjjAdd(current, current)
    value >>= 1n
  }
  return result
}

function summarizeDurations(label, values) {
  if (values.length === 0) {
    return {
      label,
      count: 0,
      avgMs: null,
      minMs: null,
      p50Ms: null,
      p95Ms: null,
      maxMs: null,
    }
  }

  const total = values.reduce((sum, value) => sum + value, 0)
  return {
    label,
    count: values.length,
    avgMs: total / values.length,
    minMs: Math.min(...values),
    p50Ms: computePercentile(values, 50),
    p95Ms: computePercentile(values, 95),
    maxMs: Math.max(...values),
  }
}

function parseMaybeNumber(value) {
  if (typeof value !== 'string') return value
  const trimmed = value.trim()
  if (/^0x[0-9a-f]+$/i.test(trimmed)) return Number.parseInt(trimmed, 16)
  if (/^-?\d+(?:\.\d+)?$/.test(trimmed)) return Number.parseFloat(trimmed)
  return value
}

function parseUintLikeBigInt(value) {
  if (typeof value === 'bigint') return value
  if (typeof value === 'number') return BigInt(value)
  const raw = String(value ?? '').trim()
  if (!raw) return null
  if (/^0x[0-9a-f]+$/i.test(raw)) return BigInt(raw)
  if (/^\d+$/.test(raw)) return BigInt(raw)
  return null
}

function generatorTallyPublicKeyHex() {
  const x = BigInt('19698561148652590122159747500897617769866003486955115824547446575314762165298')
  const y = BigInt('19298250018296453272277890825869354524455968081175474282777126169995084727839')
  const encode = (value) => Buffer.from(value.toString(16).padStart(64, '0'), 'hex').reverse()
  return `0x${Buffer.concat([encode(x), encode(y)]).toString('hex')}`
}

function generatorTallyPublicKeyPoint() {
  return {
    x: BigInt('19698561148652590122159747500897617769866003486955115824547446575314762165298'),
    y: BigInt('19298250018296453272277890825869354524455968081175474282777126169995084727839'),
  }
}

function syntheticScalar(seed) {
  const value = parseUintLikeBigInt(seed)
  if (value === null) return 1n
  return (value % (BJJ_SUBGROUP_ORDER - 1n)) + 1n
}

function syntheticBenchmarkPoint(seed) {
  return bjjScalarMul(generatorTallyPublicKeyPoint(), syntheticScalar(seed))
}

function buildSyntheticCiphertextPointSeeds({ candidateIndex, nullifier, electionId }) {
  const candidateSeed = BigInt(candidateIndex + 1)
  const nullifierSeed = BigInt(nullifier)
  const electionSeed = BigInt(electionId)
  const base = electionSeed * 97n + nullifierSeed * 131n + candidateSeed * 17n
  return {
    rSeed: base * 2n - 1n,
    cSeed: base * 2n,
  }
}

function buildSyntheticPartialDecryptPoint(candidateIndex, authorityIndex, candidateCount) {
  const base = BigInt(candidateCount) * 1_000n + BigInt(authorityIndex + 1) * 101n + BigInt(candidateIndex + 1) * 13n
  return syntheticBenchmarkPoint(base)
}

function buildSyntheticLagrangeCoeffs(threshold) {
  return Array.from({ length: threshold }, (_, index) => BigInt(index + 1))
}

function computePracticalBlockEstimate(blockGasLimit, medianGasUsed, configuredBlockGasLimit) {
  const gasLimit = parseUintLikeBigInt(blockGasLimit)
  if (gasLimit === null || medianGasUsed <= 0) {
    return {
      estimatedMaxPerBlock: null,
      reason: 'missing-gas-data',
    }
  }

  if (configuredBlockGasLimit !== null && gasLimit === configuredBlockGasLimit && gasLimit >= PRACTICAL_BLOCK_GAS_LIMIT_MAX) {
    return {
      estimatedMaxPerBlock: null,
      reason: 'configured-gas-limit-is-a-permissive-private-chain-default',
    }
  }

  if (gasLimit >= PRACTICAL_BLOCK_GAS_LIMIT_MAX) {
    return {
      estimatedMaxPerBlock: null,
      reason: 'block-gas-limit-is-too-high-to-treat-as-a-practical-throughput-ceiling',
    }
  }

  return {
    estimatedMaxPerBlock: Number(gasLimit / BigInt(medianGasUsed)),
    reason: null,
  }
}

function maxBigInt(left, right) {
  return left > right ? left : right
}

async function estimateGasWithFallback(estimate, fallbackGasLimit) {
  try {
    return await estimate()
  } catch {
    return fallbackGasLimit
  }
}

function syntheticSnapshotHash(seed) {
  const bytes = randomBytes(32)
  bytes.write(seed.slice(0, Math.min(seed.length, 16)), 0, 'utf8')
  return `0x${bytes.toString('hex')}`
}

function syntheticElectionId(prefix) {
  const randomSuffix = randomBytes(8).toString('hex')
  return BigInt(`0x${Buffer.from(`${prefix}-${randomSuffix}`).toString('hex').slice(0, 16) || '1'}`)
}

function parseMemoryLimitToMiB(value) {
  if (!value) return null
  const match = String(value).trim().match(/^([0-9]+(?:\.[0-9]+)?)([bkmg])?$/i)
  if (!match) return null
  const amount = Number.parseFloat(match[1])
  const unit = (match[2] ?? 'b').toLowerCase()
  switch (unit) {
    case 'g':
      return amount * 1024
    case 'm':
      return amount
    case 'k':
      return amount / 1024
    case 'b':
    default:
      return amount / (1024 * 1024)
  }
}

async function waitForReceipt(provider, txHash, timeoutMs = DEFAULT_RPC_TIMEOUT_MS) {
  const startedAt = Date.now()
  while (Date.now() - startedAt < timeoutMs) {
    const receipt = await provider.getTransactionReceipt(txHash)
    if (receipt) {
      const status = receipt.status == null ? 1 : Number(receipt.status)
      if (status === 0) {
        throw new Error(`Transaction ${txHash} reverted`)
      }
      return receipt
    }
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  throw new Error(`Timed out waiting for receipt ${txHash}`)
}

async function waitForRpc(url, timeoutMs = DEFAULT_RPC_TIMEOUT_MS) {
  const startedAt = Date.now()
  while (Date.now() - startedAt < timeoutMs) {
    try {
      const response = await rpcCall(url, 'web3_clientVersion', [])
      if (response.result) return
    } catch {
      // retry
    }
    await new Promise((resolve) => setTimeout(resolve, 1_000))
  }
  throw new Error(`RPC did not become ready in time at ${url}`)
}

async function rpcCall(url, method, params) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', method, params, id: Date.now() }),
  })
  const payload = await response.json()
  if (payload.error) {
    throw new Error(`${method} failed: ${JSON.stringify(payload.error)}`)
  }
  return payload
}

async function readDeployerPrivateKey(baseDataDir, electionId) {
  const keyPath = path.join(baseDataDir, 'chains', electionId, 'rpc', 'key')
  const privateKey = (await fs.readFile(keyPath, 'utf8')).trim()
  return privateKey.startsWith('0x') ? privateKey : `0x${privateKey}`
}

async function readDockerStatsByPrefix(prefixes) {
  const { stdout } = await execCommand('docker', ['stats', '--no-stream', '--format', '{{json .}}'], { capture: true })
  const lines = stdout.split(/\r?\n/).filter(Boolean)
  const rows = lines.map((line) => JSON.parse(line))
    .filter((entry) => prefixes.some((prefix) => String(entry.Name ?? '').startsWith(prefix)))

  const sumMiB = (text) => {
    const usage = String(text ?? '').split('/')[0]?.trim() ?? '0'
    const match = usage.match(/^([0-9.]+)([KMG]iB|B)$/)
    if (!match) return 0
    const value = Number.parseFloat(match[1])
    const unit = match[2]
    if (unit === 'GiB') return value * 1024
    if (unit === 'MiB') return value
    if (unit === 'KiB') return value / 1024
    return value / (1024 * 1024)
  }

  const parsePercent = (text) => Number.parseFloat(String(text ?? '').replace('%', '')) || 0

  return {
    containers: rows.map((entry) => ({
      name: entry.Name,
      cpuPercent: parsePercent(entry.CPUPerc),
      memoryMiB: sumMiB(entry.MemUsage),
      netIO: entry.NetIO,
      blockIO: entry.BlockIO,
      pids: parseMaybeNumber(entry.PIDs),
    })),
    totals: {
      containerCount: rows.length,
      cpuPercent: rows.reduce((sum, entry) => sum + parsePercent(entry.CPUPerc), 0),
      memoryMiB: rows.reduce((sum, entry) => sum + sumMiB(entry.MemUsage), 0),
    },
  }
}

function buildLoopbackSet(index) {
  const secondOctet = 10 + index
  return {
    isego: `127.${secondOctet}.0.1`,
    empresa: `127.${secondOctet}.0.2`,
    auditora: `127.${secondOctet}.0.3`,
  }
}

async function createNetworkConfig(baseConfig, configPath, {
  stateDir,
  rpcPort,
  p2pBase,
  loopbacks,
  blockPeriodSeconds,
}) {
  const config = {
    ...baseConfig,
    BESU_BASE_DATA_DIR: stateDir,
    BESU_RPC_HTTP_PORT: String(rpcPort),
    BESU_DOCKER_MEMORY_LIMIT: baseConfig.BESU_DOCKER_MEMORY_LIMIT ?? DEFAULT_CONTAINER_MEMORY_LIMIT,
    BESU_DOCKER_PIDS_LIMIT: baseConfig.BESU_DOCKER_PIDS_LIMIT ?? DEFAULT_CONTAINER_PIDS_LIMIT,
    RPC_URL: `http://${loopbacks.isego}:${rpcPort}`,
    RPC_P2P_PORT: String(p2pBase),
    VALIDATOR_ISEGO1_P2P_PORT: String(p2pBase + 1),
    VALIDATOR_ISEGO2_P2P_PORT: String(p2pBase + 2),
    VALIDATOR_EMPRESA_P2P_PORT: String(p2pBase + 3),
    VALIDATOR_AUDITORA_P2P_PORT: String(p2pBase + 4),
    ISEGO_WG_IP: loopbacks.isego,
    EMPRESA_WG_IP: loopbacks.empresa,
    AUDITORA_WG_IP: loopbacks.auditora,
    QBFT_BLOCK_PERIOD_SECONDS: String(blockPeriodSeconds),
  }
  await writeText(configPath, serializeEnvFile(config))
  return config
}

async function startBenchmarkNetwork({
  baseConfig,
  workingDir,
  benchmarkName,
  clean,
  reuse,
  index = 0,
  chainId = 1337,
  blockPeriodSeconds = 2,
}) {
  const electionId = `${benchmarkName}-${index + 1}`
  const stateDir = path.join(workingDir, 'state', electionId)
  const configPath = path.join(workingDir, `${electionId}.env`)
  const loopbacks = buildLoopbackSet(index)
  const rpcPort = 8545 + (index * 100)
  const p2pBase = 30302 + (index * 100)

  const config = await createNetworkConfig(baseConfig, configPath, {
    stateDir,
    rpcPort,
    p2pBase,
    loopbacks,
    blockPeriodSeconds,
  })

  const args = ['--config', configPath, '--election-id', electionId, '--chain-id', String(chainId)]
  if (clean) args.unshift('--clean')

  if (!reuse) {
    const startedAt = performance.now()
    await execCommand('bash', [BESU_NETWORK_SCRIPT, ...args], {
      cwd: WORKSPACE_ROOT,
      capture: true,
      logPrefix: `[${electionId}] `,
    })
    await waitForRpc(config.RPC_URL)
    return {
      electionId,
      configPath,
      baseDataDir: stateDir,
      rpcUrl: config.RPC_URL,
      startupMs: performance.now() - startedAt,
      containerPrefix: `besu-${electionId}-`,
      blockPeriodSeconds,
      configuredBlockGasLimit: parseUintLikeBigInt(config.DEFAULT_GAS_LIMIT),
    }
  }

  await waitForRpc(config.RPC_URL)
  return {
    electionId,
    configPath,
    baseDataDir: stateDir,
    rpcUrl: config.RPC_URL,
    startupMs: 0,
    containerPrefix: `besu-${electionId}-`,
    blockPeriodSeconds,
    configuredBlockGasLimit: parseUintLikeBigInt(config.DEFAULT_GAS_LIMIT),
  }
}

async function stopBenchmarkNetwork(network) {
  await execCommand('bash', [BESU_NETWORK_SCRIPT, '--clean-only', '--config', network.configPath, '--election-id', network.electionId], {
    cwd: WORKSPACE_ROOT,
    capture: true,
    logPrefix: `[${network.electionId}:cleanup] `,
  })
}

async function createProviderAndWallet(network) {
  const provider = new JsonRpcProvider(network.rpcUrl)
  const privateKey = await readDeployerPrivateKey(network.baseDataDir, network.electionId)
  const wallet = new Wallet(privateKey, provider)
  return { provider, wallet }
}

function buildVotePublicInputs({ candidateCount, merkleRoot, nullifier, electionId }) {
  const tallyPk = generatorTallyPublicKeyPoint()
  const inputs = [tallyPk.x, tallyPk.y, BigInt(merkleRoot), BigInt(nullifier), BigInt(electionId)]
  for (let index = 0; index < candidateCount; index += 1) {
    const { rSeed, cSeed } = buildSyntheticCiphertextPointSeeds({
      candidateIndex: index,
      nullifier,
      electionId,
    })
    const rPoint = syntheticBenchmarkPoint(rSeed)
    const cPoint = syntheticBenchmarkPoint(cSeed)
    inputs.push(rPoint.x, rPoint.y, cPoint.x, cPoint.y)
  }
  return inputs
}

async function deploySyntheticElection({
  network,
  candidateCount,
  threshold,
  authorities,
  votingWindow,
  outputDir,
  label,
}) {
  const privateKey = await readDeployerPrivateKey(network.baseDataDir, network.electionId)
  const electionId = syntheticElectionId(label)
  const outputPath = path.join(outputDir, `${label}.json`)
  const env = {
    LOCALHOST_RPC_URL: network.rpcUrl,
    DEPLOYER_PRIVATE_KEY: privateKey,
    DEPLOY_ELECTION_ID: electionId.toString(),
    DEPLOY_MERKLE_ROOT: '1',
    DEPLOY_SNAPSHOT_HASH: syntheticSnapshotHash(label),
    DEPLOY_CANDIDATE_COUNT: String(candidateCount),
    DEPLOY_TALLY_PUBLIC_KEY: generatorTallyPublicKeyHex(),
    DEPLOY_VOTING_STARTS_AT: String(votingWindow.start),
    DEPLOY_VOTING_ENDS_AT: String(votingWindow.end),
    DEPLOY_THRESHOLD: String(threshold),
    DEPLOY_AUTHORITIES: authorities.join(','),
    DEPLOY_MOCK_VERIFIER: '1',
    DEPLOY_OUTPUT: outputPath,
  }

  const startedAt = performance.now()
  const { stdout } = await execCommand(process.execPath, [DEPLOY_LOCALHOST_SCRIPT], {
    cwd: WORKSPACE_ROOT,
    env,
    capture: true,
  })
  const elapsedMs = performance.now() - startedAt
  const deployment = JSON.parse(await fs.readFile(outputPath, 'utf8'))
  const verifierTxHash = stdout.match(/MockGroth16Verifier tx: (0x[0-9a-fA-F]+)/)?.[1] ?? null
  const votingTxHash = stdout.match(/VotingContract tx: (0x[0-9a-fA-F]+)/)?.[1] ?? deployment.votingContractDeployment.txHash
  return { deployment, elapsedMs, verifierTxHash, votingTxHash }
}

async function benchmarkRpcBaseline(network, config) {
  const runs = []
  for (const { name, params } of METHOD_SET) {
    for (const concurrency of config.concurrencies) {
      const durations = []
      let completed = 0
      let cursor = 0
      const startedAt = performance.now()
      const worker = async () => {
        while (cursor < config.iterations) {
          cursor += 1
          const callStartedAt = performance.now()
          await rpcCall(network.rpcUrl, name, params)
          durations.push(performance.now() - callStartedAt)
          completed += 1
        }
      }
      await Promise.all(Array.from({ length: concurrency }, () => worker()))
      const elapsedMs = performance.now() - startedAt
      runs.push({
        method: name,
        concurrency,
        iterations: completed,
        elapsedMs,
        requestsPerSecond: completed / (elapsedMs / 1_000),
        latency: summarizeDurations(name, durations),
      })
    }
  }
  return runs
}

async function benchmarkTransfers(network, {
  txCount,
  concurrency,
}) {
  const { provider, wallet } = await createProviderAndWallet(network)
  const feeData = await provider.getFeeData()
  const gasPrice = feeData.gasPrice ?? DEFAULT_GAS_PRICE
  let nextNonce = await wallet.getNonce('pending')
  const submissions = []

  const submitTransfer = async (index) => {
    const nonce = nextNonce
    nextNonce += 1
    const sentAt = performance.now()
    const transaction = await wallet.sendTransaction({
      to: wallet.address,
      value: 0n,
      gasPrice,
      gasLimit: 21_000n,
      nonce,
    })
    const receipt = await waitForReceipt(provider, transaction.hash)
    const confirmedAt = performance.now()
    const block = await provider.getBlock(receipt.blockNumber)
    submissions[index] = {
      hash: transaction.hash,
      nonce,
      gasUsed: Number(receipt.gasUsed),
      blockNumber: Number(receipt.blockNumber),
      blockTimestamp: Number(block?.timestamp ?? 0),
      submitMs: sentAt,
      confirmMs: confirmedAt,
      inclusionMs: confirmedAt - sentAt,
    }
  }

  let cursor = 0
  const worker = async () => {
    while (cursor < txCount) {
      const current = cursor
      cursor += 1
      await submitTransfer(current)
    }
  }

  const startedAt = performance.now()
  await Promise.all(Array.from({ length: concurrency }, () => worker()))
  const elapsedMs = performance.now() - startedAt

  const inclusionMs = submissions.map((entry) => entry.inclusionMs)
  const gasUsed = submissions.map((entry) => entry.gasUsed)
  const blocks = [...new Set(submissions.map((entry) => entry.blockNumber))]
  const latestBlock = await provider.getBlock('latest')
  const blockGasLimit = parseUintLikeBigInt(latestBlock?.gasLimit ?? 0n) ?? 0n
  const medianGas = computePercentile(gasUsed, 50) ?? 0
  const capacityEstimate = computePracticalBlockEstimate(
    blockGasLimit,
    medianGas,
    network.configuredBlockGasLimit ?? null,
  )

  return {
    txCount,
    concurrency,
    elapsedMs,
    submittedPerSecond: txCount / (elapsedMs / 1_000),
    blockCount: blocks.length,
    averageTxPerBlock: blocks.length === 0 ? 0 : txCount / blocks.length,
    latestBlockGasLimit: blockGasLimit.toString(),
    estimatedMaxTransfersPerBlock: capacityEstimate.estimatedMaxPerBlock,
    estimatedMaxTransfersPerBlockReason: capacityEstimate.reason,
    latency: summarizeDurations('transfer', inclusionMs),
    gas: summarizeDurations('transfer-gas', gasUsed),
  }
}

async function fundAuthorities(wallet, authorities, provider) {
  let nonce = await wallet.getNonce('pending')
  for (const authority of authorities) {
    const balance = await provider.getBalance(authority.address)
    if (balance >= parseEther('0.05')) continue
    const transaction = await wallet.sendTransaction({
      to: authority.address,
      value: parseEther('0.1'),
      gasLimit: 21_000n,
      gasPrice: DEFAULT_GAS_PRICE,
      nonce,
    })
    nonce += 1
    await waitForReceipt(provider, transaction.hash)
  }
}

async function benchmarkContractDeployments(network, config, outputDir) {
  const { wallet } = await createProviderAndWallet(network)
  const results = []
  for (const candidateCount of config.candidateCounts) {
    for (let repeat = 0; repeat < config.repeats; repeat += 1) {
      const label = `deploy-k${candidateCount}-r${repeat + 1}`
      const deploymentResult = await deploySyntheticElection({
        network,
        candidateCount,
        threshold: 1,
        authorities: [wallet.address],
        votingWindow: {
          start: Math.floor(Date.now() / 1_000) - 30,
          end: Math.floor(Date.now() / 1_000) + 3_600,
        },
        outputDir,
        label,
      })

      const provider = new JsonRpcProvider(network.rpcUrl)
      const votingReceipt = await waitForReceipt(provider, deploymentResult.votingTxHash)
      const verifierReceipt = deploymentResult.verifierTxHash
        ? await waitForReceipt(provider, deploymentResult.verifierTxHash)
        : null

      results.push({
        candidateCount,
        repeat: repeat + 1,
        wallclockMs: deploymentResult.elapsedMs,
        compileMs: deploymentResult.deployment.timings?.compileMs ?? null,
        deployMs: deploymentResult.deployment.timings?.deployMs ?? null,
        verifierDeployMs: deploymentResult.deployment.timings?.verifierDeployMs ?? null,
        votingDeployMs: deploymentResult.deployment.timings?.votingDeployMs ?? null,
        verifierGasUsed: verifierReceipt ? Number(verifierReceipt.gasUsed) : null,
        votingGasUsed: Number(votingReceipt.gasUsed),
      })
    }
  }
  return results
}

async function benchmarkContractVotes(network, config, outputDir) {
  const { provider, wallet } = await createProviderAndWallet(network)
  const feeData = await provider.getFeeData()
  const gasPrice = feeData.gasPrice ?? DEFAULT_GAS_PRICE
  const results = []

  for (const candidateCount of config.candidateCounts) {
    const deployment = await deploySyntheticElection({
      network,
      candidateCount,
      threshold: 1,
      authorities: [wallet.address],
      votingWindow: {
        start: Math.floor(Date.now() / 1_000) - 60,
        end: Math.floor(Date.now() / 1_000) + 3_600,
      },
      outputDir,
      label: `vote-k${candidateCount}`,
    })

    const contract = new Contract(deployment.deployment.votingContractAddress, VOTING_CONTRACT_ABI, wallet)
    let nextNonce = await wallet.getNonce('pending')
    const submissions = []
    const sendVote = async (index) => {
      const nonce = nextNonce
      nextNonce += 1
      const nullifier = BigInt(index + 1)
      const publicInputs = buildVotePublicInputs({
        candidateCount,
        merkleRoot: 1,
        nullifier,
        electionId: deployment.deployment.electionId,
      })
      const fallbackGasLimit = 5_000_000n + BigInt(candidateCount) * 5_000_000n
      const estimatedGas = await estimateGasWithFallback(
        () => contract.castVote.estimateGas(publicInputs, MOCK_PROOF_TUPLE),
        fallbackGasLimit,
      )
      const transactionRequest = await contract.castVote.populateTransaction(publicInputs, MOCK_PROOF_TUPLE)
      transactionRequest.nonce = nonce
      transactionRequest.gasPrice = gasPrice
      const bufferedEstimate = estimatedGas + (estimatedGas * 2n) + 500_000n
      transactionRequest.gasLimit = maxBigInt(bufferedEstimate, fallbackGasLimit)
      const sentAt = performance.now()
      const transaction = await wallet.sendTransaction(transactionRequest)
      const receipt = await waitForReceipt(provider, transaction.hash)
      const confirmedAt = performance.now()
      submissions[index] = {
        gasUsed: Number(receipt.gasUsed),
        inclusionMs: confirmedAt - sentAt,
        blockNumber: Number(receipt.blockNumber),
      }
    }

    let cursor = 0
    const worker = async () => {
      while (cursor < config.txCount) {
        const current = cursor
        cursor += 1
        await sendVote(current)
      }
    }

    const startedAt = performance.now()
    await Promise.all(Array.from({ length: config.concurrency }, () => worker()))
    const elapsedMs = performance.now() - startedAt
    const latestBlock = await provider.getBlock('latest')
    const medianGas = computePercentile(submissions.map((entry) => entry.gasUsed), 50) ?? 0
    const capacityEstimate = computePracticalBlockEstimate(
      latestBlock?.gasLimit ?? 0n,
      medianGas,
      network.configuredBlockGasLimit ?? null,
    )

    results.push({
      candidateCount,
      txCount: config.txCount,
      concurrency: config.concurrency,
      elapsedMs,
      throughput: config.txCount / (elapsedMs / 1_000),
      gas: summarizeDurations('castVote-gas', submissions.map((entry) => entry.gasUsed)),
      latency: summarizeDurations('castVote', submissions.map((entry) => entry.inclusionMs)),
      estimatedMaxVotesPerBlock: capacityEstimate.estimatedMaxPerBlock,
      estimatedMaxVotesPerBlockReason: capacityEstimate.reason,
    })
  }

  return results
}

async function benchmarkContractTally(network, config, outputDir) {
  const { provider, wallet } = await createProviderAndWallet(network)
  const feeData = await provider.getFeeData()
  const gasPrice = feeData.gasPrice ?? DEFAULT_GAS_PRICE
  const results = []

  for (const candidateCount of config.candidateCounts) {
    for (const threshold of config.thresholds) {
      const authorities = Array.from({ length: threshold }, () => Wallet.createRandom().connect(provider))
      await fundAuthorities(wallet, authorities, provider)

      const deployment = await deploySyntheticElection({
        network,
        candidateCount,
        threshold,
        authorities: authorities.map((authority) => authority.address),
        votingWindow: {
          start: Math.floor(Date.now() / 1_000) - 7_200,
          end: Math.floor(Date.now() / 1_000) - 3_600,
        },
        outputDir,
        label: `tally-k${candidateCount}-t${threshold}`,
      })

      const contract = new Contract(deployment.deployment.votingContractAddress, VOTING_CONTRACT_ABI, provider)
      const partialGas = []
      const partialLatency = []

      for (let index = 0; index < authorities.length; index += 1) {
        const authority = authorities[index]
        const connected = contract.connect(authority)
        const points = Array.from({ length: candidateCount }, (_, candidateIndex) => (
          buildSyntheticPartialDecryptPoint(candidateIndex, index, candidateCount)
        ))
        const dx = points.map((point) => point.x)
        const dy = points.map((point) => point.y)
        const partialFallbackGasLimit = 5_000_000n + BigInt(candidateCount) * 40_000_000n
        const estimatedPartialGas = await estimateGasWithFallback(
          () => connected.submitPartialDecrypt.estimateGas(index, dx, dy),
          partialFallbackGasLimit,
        )
        const gasLimit = estimatedPartialGas + 200_000n
        const sentAt = performance.now()
        const transaction = await connected.submitPartialDecrypt(index, dx, dy, { gasLimit, gasPrice })
        const receipt = await waitForReceipt(provider, transaction.hash)
        partialGas.push(Number(receipt.gasUsed))
        partialLatency.push(performance.now() - sentAt)
      }

      const ownerContract = contract.connect(wallet)
      const authIndices = Array.from({ length: threshold }, (_, index) => BigInt(index))
      const lagrangeCoeffs = buildSyntheticLagrangeCoeffs(threshold)
      const finalizeFallbackGasLimit = 5_000_000n + BigInt(candidateCount * threshold) * 10_000_000n
      const estimatedFinalizeGas = await estimateGasWithFallback(
        () => ownerContract.finalizeTally.estimateGas(authIndices, lagrangeCoeffs),
        finalizeFallbackGasLimit,
      )
      const finalizeGasLimit = estimatedFinalizeGas + 200_000n
      const finalizeStartedAt = performance.now()
      const finalizeTx = await ownerContract.finalizeTally(authIndices, lagrangeCoeffs, { gasLimit: finalizeGasLimit, gasPrice })
      const finalizeReceipt = await waitForReceipt(provider, finalizeTx.hash)
      const finalizeLatency = performance.now() - finalizeStartedAt

      results.push({
        candidateCount,
        threshold,
        partialDecrypt: {
          gas: summarizeDurations('submitPartialDecrypt-gas', partialGas),
          latency: summarizeDurations('submitPartialDecrypt', partialLatency),
        },
        finalizeTally: {
          gasUsed: Number(finalizeReceipt.gasUsed),
          latencyMs: finalizeLatency,
        },
      })
    }
  }

  return results
}

async function benchmarkMultiNetwork(baseConfig, config, outputDir) {
  const results = []
  const activeNetworks = []
  const availableMemoryMiB = await readAvailableMemoryMiB()
  const perContainerMemoryMiB = parseMemoryLimitToMiB(baseConfig.BESU_DOCKER_MEMORY_LIMIT ?? DEFAULT_CONTAINER_MEMORY_LIMIT)
  const configuredPerNetworkMemoryMiB = perContainerMemoryMiB === null
    ? null
    : perContainerMemoryMiB * VALIDATORS_PER_NETWORK
  const memoryBudgetMiB = availableMemoryMiB === null
    ? null
    : Math.floor(availableMemoryMiB * DEFAULT_MULTI_NETWORK_MEMORY_FRACTION)
  const requestedCounts = config.counts.length > 0 ? [...config.counts].sort((left, right) => left - right) : [1]
  const maxRequestedCount = requestedCounts[requestedCounts.length - 1] ?? 1
  const effectiveCounts = []

  if (memoryBudgetMiB !== null && configuredPerNetworkMemoryMiB !== null && configuredPerNetworkMemoryMiB > 0) {
    const memoryCappedCount = Math.max(1, Math.floor(memoryBudgetMiB / configuredPerNetworkMemoryMiB))
    const upperBound = Math.max(1, Math.min(maxRequestedCount, memoryCappedCount))
    for (let count = 1; count <= upperBound; count += 1) {
      effectiveCounts.push(count)
    }
  } else {
    effectiveCounts.push(...requestedCounts)
  }

  try {
    for (const count of effectiveCounts) {
      if (
        memoryBudgetMiB !== null
        && configuredPerNetworkMemoryMiB !== null
        && (count * configuredPerNetworkMemoryMiB) > memoryBudgetMiB
      ) {
        break
      }

      while (activeNetworks.length < count) {
        const network = await startBenchmarkNetwork({
          baseConfig,
          workingDir: path.join(outputDir, 'multi-network'),
          benchmarkName: 'bench-multi',
          clean: false,
          reuse: false,
          index: NETWORK_INDEX_BASES.multiNetwork + activeNetworks.length,
          chainId: 13_370 + activeNetworks.length + 1,
          blockPeriodSeconds: 2,
        })
        activeNetworks.push(network)
      }

      const prefixes = activeNetworks.map((network) => network.containerPrefix)
      const stats = await readDockerStatsByPrefix(prefixes)
      const rpcChecks = []
      for (const network of activeNetworks) {
        const durations = []
        for (let index = 0; index < config.rpcChecksPerNetwork; index += 1) {
          const startedAt = performance.now()
          await rpcCall(network.rpcUrl, 'eth_blockNumber', [])
          durations.push(performance.now() - startedAt)
        }
        rpcChecks.push({
          electionId: network.electionId,
          rpcUrl: network.rpcUrl,
          latency: summarizeDurations('eth_blockNumber', durations),
        })
      }

      results.push({
        networkCount: count,
        memoryBudgetMiB,
        availableMemoryMiB,
        configuredPerNetworkMemoryMiB,
        startupMs: activeNetworks.map((network) => ({ electionId: network.electionId, startupMs: network.startupMs })),
        resources: stats,
        rpcChecks,
      })
    }
  } finally {
    if (process.env.PTI_BESU_BENCH_KEEP_NETWORKS !== '1') {
      for (const network of activeNetworks.reverse()) {
        await stopBenchmarkNetwork(network).catch((error) => {
          console.warn(`[WARN] Failed to stop ${network.electionId}: ${error.message}`)
        })
      }
    }
  }

  return results
}

async function benchmarkTransferSweep(baseConfig, config, outputDir) {
  const results = []
  for (let index = 0; index < config.blockPeriods.length; index += 1) {
    const blockPeriodSeconds = config.blockPeriods[index]
    const network = await startBenchmarkNetwork({
      baseConfig,
      workingDir: path.join(outputDir, 'transfer-sweep'),
      benchmarkName: 'bench-transfer',
      clean: true,
      reuse: false,
      index: NETWORK_INDEX_BASES.transferSweep + index,
      chainId: 23_000 + index,
      blockPeriodSeconds,
    })
    try {
      const transfer = await benchmarkTransfers(network, {
        txCount: config.txCount,
        concurrency: config.concurrency,
      })
      const resources = await readDockerStatsByPrefix([network.containerPrefix])
      results.push({
        blockPeriodSeconds,
        network: {
          electionId: network.electionId,
          rpcUrl: network.rpcUrl,
          startupMs: network.startupMs,
        },
        transfer,
        resources,
      })
    } finally {
      if (process.env.PTI_BESU_BENCH_KEEP_NETWORKS !== '1') {
        await stopBenchmarkNetwork(network)
      }
    }
  }
  return results
}

async function createSummaryMarkdown(report) {
  const lines = [
    '# Besu Benchmark Summary',
    '',
    `Generated: ${report.generatedAt}`,
    `Profile: ${report.profile}`,
    '',
    '## Scenarios',
  ]

  for (const scenario of report.scenarios) {
    lines.push(`- \`${scenario.name}\`: ${scenario.status}`)
  }

  const rpcScenario = report.scenarios.find((scenario) => scenario.name === 'rpc-baseline' && scenario.status === 'ok')
  if (rpcScenario) {
    lines.push('', '## RPC Baseline Highlights')
    for (const run of rpcScenario.result) {
      lines.push(`- \`${run.method}\` @ concurrency ${run.concurrency}: ${run.requestsPerSecond.toFixed(2)} req/s, p95 ${run.latency.p95Ms?.toFixed(2) ?? 'n/a'} ms`)
    }
  }

  const transferScenario = report.scenarios.find((scenario) => scenario.name === 'transfer-sweep' && scenario.status === 'ok')
  if (transferScenario) {
    lines.push('', '## Transfer Sweep Highlights')
    for (const run of transferScenario.result) {
      lines.push(`- blockPeriod=${run.blockPeriodSeconds}s: ${run.transfer.submittedPerSecond.toFixed(2)} tx/s, p95 ${run.transfer.latency.p95Ms?.toFixed(2) ?? 'n/a'} ms, avg tx/block ${run.transfer.averageTxPerBlock.toFixed(2)}`)
    }
  }

  const voteScenario = report.scenarios.find((scenario) => scenario.name === 'contract-vote-scaling' && scenario.status === 'ok')
  if (voteScenario) {
    lines.push('', '## Contract Vote Scaling')
    for (const run of voteScenario.result) {
      lines.push(`- k=${run.candidateCount}: throughput ${run.throughput.toFixed(2)} tx/s, median gas ${run.gas.p50Ms?.toFixed(0) ?? 'n/a'}, estimated max/block ${run.estimatedMaxVotesPerBlock ?? 'n/a'}`)
    }
  }

  const multiNetworkScenario = report.scenarios.find((scenario) => scenario.name === 'multi-network-resources' && scenario.status === 'ok')
  if (multiNetworkScenario) {
    lines.push('', '## Multi-network Resources')
    for (const run of multiNetworkScenario.result) {
      lines.push(`- ${run.networkCount} networks: ${run.resources.totals.containerCount} containers, ${run.resources.totals.cpuPercent.toFixed(2)}% CPU total, ${run.resources.totals.memoryMiB.toFixed(2)} MiB total memory`)
    }
  }

  lines.push('')
  return `${lines.join('\n')}\n`
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  const availableScenarios = [
    'rpc-baseline',
    'transfer-sweep',
    'contract-deploy',
    'contract-vote-scaling',
    'contract-tally-scaling',
    'multi-network-resources',
  ]

  if (options.list) {
    for (const scenario of availableScenarios) {
      console.log(scenario)
    }
    return
  }

  const scenarioFilter = options.scenarios.length > 0
    ? new Set(options.scenarios)
    : new Set(availableScenarios)

  const profile = PROFILES[options.profile]
  const totalMemoryMiB = await readSystemMemoryMiB()

  if (options.profile === 'full' && !options.allowHeavy) {
    throw new Error('profile=full is blocked by default. Re-run with --allow-heavy if you really want the high-load suite.')
  }

  if (!options.force && totalMemoryMiB !== null && totalMemoryMiB < profile.minSystemMemoryMiB) {
    throw new Error(
      `Refusing to run profile=${options.profile} on this machine: detected ${totalMemoryMiB} MiB RAM, recommended minimum is ${profile.minSystemMemoryMiB} MiB. Use --force only if you have checked the host can absorb it.`,
    )
  }

  const outputDir = options.outputDir
    ? path.resolve(options.outputDir)
    : path.join(DEFAULT_OUTPUT_ROOT, formatIsoTimestamp())
  await ensureDir(outputDir)

  const baseConfig = applyRuntimeEnvOverrides(await loadConfigTemplate(CONFIG_DEV_ENV))
  const report = {
    generatedAt: new Date().toISOString(),
    profile: options.profile,
    outputDir,
    systemMemoryMiB: totalMemoryMiB,
    scenarios: [],
  }

  if (options.keepNetworks) {
    process.env.PTI_BESU_BENCH_KEEP_NETWORKS = '1'
  }

  const scenarioRunners = {
    'rpc-baseline': async () => {
      if (options.reuseNetwork) {
        const rpcUrl = baseConfig.RPC_URL
        const baseDataDir = resolveConfigPathValue(CONFIG_DEV_ENV, baseConfig.BESU_BASE_DATA_DIR)
        const network = {
          electionId: baseConfig.CHAIN_REF ?? 'local-besu-001',
          configPath: CONFIG_DEV_ENV,
          baseDataDir,
          rpcUrl,
          startupMs: 0,
          containerPrefix: `besu-${baseConfig.CHAIN_REF ?? 'local-besu-001'}-`,
          blockPeriodSeconds: Number.parseInt(baseConfig.QBFT_BLOCK_PERIOD_SECONDS ?? '2', 10),
          configuredBlockGasLimit: parseUintLikeBigInt(baseConfig.DEFAULT_GAS_LIMIT),
        }
        await waitForRpc(network.rpcUrl)
        return benchmarkRpcBaseline(network, profile.rpcBaseline)
      }

      const workingDir = path.join(outputDir, 'rpc-baseline')
      const network = await startBenchmarkNetwork({
        baseConfig,
        workingDir,
        benchmarkName: 'bench-rpc',
        clean: !options.reuseNetwork,
        reuse: options.reuseNetwork,
        index: NETWORK_INDEX_BASES.rpcBaseline,
      })
      try {
        return await benchmarkRpcBaseline(network, profile.rpcBaseline)
      } finally {
        if (!options.keepNetworks) {
          await stopBenchmarkNetwork(network)
        }
      }
    },
    'transfer-sweep': async () => benchmarkTransferSweep(baseConfig, profile.transferSweep, outputDir),
    'contract-deploy': async () => {
      const workingDir = path.join(outputDir, 'contract-deploy')
      const network = await startBenchmarkNetwork({
        baseConfig,
        workingDir,
        benchmarkName: 'bench-deploy',
        clean: true,
        reuse: false,
        index: NETWORK_INDEX_BASES.contractDeploy,
      })
      try {
        return await benchmarkContractDeployments(network, profile.deployContracts, workingDir)
      } finally {
        if (!options.keepNetworks) await stopBenchmarkNetwork(network)
      }
    },
    'contract-vote-scaling': async () => {
      const workingDir = path.join(outputDir, 'contract-vote-scaling')
      const network = await startBenchmarkNetwork({
        baseConfig,
        workingDir,
        benchmarkName: 'bench-votes',
        clean: true,
        reuse: false,
        index: NETWORK_INDEX_BASES.contractVote,
      })
      try {
        return await benchmarkContractVotes(network, profile.contractVotes, workingDir)
      } finally {
        if (!options.keepNetworks) await stopBenchmarkNetwork(network)
      }
    },
    'contract-tally-scaling': async () => {
      const workingDir = path.join(outputDir, 'contract-tally-scaling')
      const network = await startBenchmarkNetwork({
        baseConfig,
        workingDir,
        benchmarkName: 'bench-tally',
        clean: true,
        reuse: false,
        index: NETWORK_INDEX_BASES.contractTally,
      })
      try {
        return await benchmarkContractTally(network, profile.contractTally, workingDir)
      } finally {
        if (!options.keepNetworks) await stopBenchmarkNetwork(network)
      }
    },
    'multi-network-resources': async () => benchmarkMultiNetwork(baseConfig, profile.multiNetwork, outputDir),
  }

  for (const scenarioName of availableScenarios) {
    if (!scenarioFilter.has(scenarioName)) continue
    process.stdout.write(`\n=== ${scenarioName} ===\n`)
    const startedAt = performance.now()
    try {
      const result = await scenarioRunners[scenarioName]()
      report.scenarios.push({
        name: scenarioName,
        status: 'ok',
        elapsedMs: performance.now() - startedAt,
        result,
      })
    } catch (error) {
      report.scenarios.push({
        name: scenarioName,
        status: 'failed',
        elapsedMs: performance.now() - startedAt,
        error: {
          message: error.message,
          stdout: error.stdout ?? '',
          stderr: error.stderr ?? '',
        },
      })
    }
  }

  await writeJson(path.join(outputDir, 'report.json'), report)
  await writeText(path.join(outputDir, 'SUMMARY.md'), await createSummaryMarkdown(report))
  console.log(`\nBenchmark report written to ${outputDir}`)
}

await main()

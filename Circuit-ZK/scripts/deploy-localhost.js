import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { performance } from 'node:perf_hooks'

import { ContractFactory, JsonRpcProvider, Wallet } from 'ethers'
import solc from 'solc'
import {
  buildGroth16ArtifactIntegrity,
  expectedGroth16PublicInputCount,
  parseVerifierPublicInputCount,
} from '../../Shared/crypto/zk-artifacts.js'

const FR_BYTES = 32
const DEFAULT_GAS_PRICE = 1000n
const DEPLOYMENT_TIMEOUT_MS = parsePositiveIntegerEnv('DEPLOYMENT_TIMEOUT_MS', 600_000)
const DEPLOYMENT_POLL_MS = parsePositiveIntegerEnv('DEPLOYMENT_POLL_MS', 2_000)

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const projectRoot = path.resolve(__dirname, '..')
const generatedContractsDir = path.resolve(projectRoot, '.generated', 'contracts')

function parsePositiveIntegerEnv(name, fallback) {
  const raw = process.env[name]
  if (raw === undefined || raw === '') {
    return fallback
  }

  if (!/^\d+$/.test(raw)) {
    throw new Error(`${name} must be a positive integer`)
  }

  const parsed = Number.parseInt(raw, 10)
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    throw new Error(`${name} must be a positive integer`)
  }

  return parsed
}

function sleep(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

function parseArgs(argv) {
  const options = {
    threshold: undefined,
    mockVerifier: false,
    mockAccept: true,
    authorities: [],
    output: null,
  }

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]

    switch (arg) {
      case '--owner':
        options.owner = argv[++index]
        break
      case '--election-id':
        options.electionId = argv[++index]
        break
      case '--merkle-root':
        options.merkleRoot = argv[++index]
        break
      case '--snapshot-hash':
        options.snapshotHash = argv[++index]
        break
      case '--candidate-count':
        options.candidateCount = Number.parseInt(argv[++index], 10)
        break
      case '--tally-public-key':
        options.tallyPublicKey = argv[++index]
        break
      case '--threshold':
        options.threshold = Number.parseInt(argv[++index], 10)
        break
      case '--voting-start':
        options.votingStartsAt = argv[++index]
        break
      case '--voting-end':
        options.votingEndsAt = argv[++index]
        break
      case '--authority':
        options.authorities.push(argv[++index])
        break
      case '--verifier-source':
        options.verifierSource = argv[++index]
        break
      case '--vote-keys-bundle':
        options.voteKeysBundlePath = argv[++index]
        break
      case '--mock-verifier':
        options.mockVerifier = true
        break
      case '--mock-reject':
        options.mockAccept = false
        break
      case '--output':
        options.output = argv[++index]
        break
      case '--help':
      case '-h':
        printHelp()
        process.exit(0)
      default:
        throw new Error(`Unknown argument: ${arg}`)
    }
  }

  options.owner ??= process.env.DEPLOY_OWNER_ADDRESS || undefined
  options.electionId ??= process.env.DEPLOY_ELECTION_ID || undefined
  options.merkleRoot ??= process.env.DEPLOY_MERKLE_ROOT || undefined
  options.snapshotHash ??= process.env.DEPLOY_SNAPSHOT_HASH || undefined
  options.candidateCount ??= process.env.DEPLOY_CANDIDATE_COUNT
    ? Number.parseInt(process.env.DEPLOY_CANDIDATE_COUNT, 10)
    : undefined
  options.tallyPublicKey ??= process.env.DEPLOY_TALLY_PUBLIC_KEY || undefined
  options.threshold ??= process.env.DEPLOY_THRESHOLD
    ? Number.parseInt(process.env.DEPLOY_THRESHOLD, 10)
    : 1
  options.votingStartsAt ??= process.env.DEPLOY_VOTING_STARTS_AT || undefined
  options.votingEndsAt ??= process.env.DEPLOY_VOTING_ENDS_AT || undefined
  if (options.authorities.length === 0 && process.env.DEPLOY_AUTHORITIES) {
    options.authorities = process.env.DEPLOY_AUTHORITIES
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean)
  }
  options.verifierSource ??= process.env.DEPLOY_VERIFIER_SOURCE || undefined
  options.voteKeysBundlePath ??= process.env.DEPLOY_VOTE_KEYS_BUNDLE || undefined
  if (!options.mockVerifier && process.env.DEPLOY_MOCK_VERIFIER === '1') {
    options.mockVerifier = true
  }
  options.output ??= process.env.DEPLOY_OUTPUT || null

  return options
}

function printHelp() {
  console.log(`Usage: node scripts/deploy-localhost.js [options]

Required for a real deployment (CLI flags or environment variables):
  --election-id <uint256|0x...>     env: DEPLOY_ELECTION_ID
  --merkle-root <uint256|0x...>     env: DEPLOY_MERKLE_ROOT
  --snapshot-hash <0x...>           env: DEPLOY_SNAPSHOT_HASH
  --candidate-count <n>             env: DEPLOY_CANDIDATE_COUNT
  --tally-public-key <0x...>        env: DEPLOY_TALLY_PUBLIC_KEY
  --voting-start <unix|iso8601>     env: DEPLOY_VOTING_STARTS_AT
  --voting-end <unix|iso8601>       env: DEPLOY_VOTING_ENDS_AT

Optional:
  --owner <0x...>              Defaults to the deployer address.
                               env: DEPLOY_OWNER_ADDRESS
  --threshold <n>              Defaults to 1. env: DEPLOY_THRESHOLD
  --authority <0x...>          Repeatable. Defaults to the deployer address.
                               env: DEPLOY_AUTHORITIES=0x...,0x...
  --verifier-source <path>     Solidity source for the generated Groth16 verifier.
                               env: DEPLOY_VERIFIER_SOURCE
  --vote-keys-bundle <path>    Optional public vote-keys bundle for preflight K validation.
                               env: DEPLOY_VOTE_KEYS_BUNDLE
  --mock-verifier              Deploy MockGroth16Verifier instead of a generated verifier.
                               env: DEPLOY_MOCK_VERIFIER=1
  --mock-reject                When used with --mock-verifier, forces verify(...) to return false.
  --output <path>              Optional JSON file for the deployment summary.
`)
}

function requireValue(value, label) {
  if (value === undefined || value === null || value === '') {
    throw new Error(`${label} is required`)
  }

  return value
}

function parseUint256(value, label) {
  const raw = requireValue(value, label)

  try {
    return BigInt(raw)
  } catch {
    throw new Error(`${label} must be a valid uint256 value`)
  }
}

function parseHex(value, label) {
  const raw = requireValue(value, label).trim()
  if (!/^0x[0-9a-fA-F]+$/.test(raw) || raw.length % 2 !== 0) {
    throw new Error(`${label} must be a 0x-prefixed hex string with an even number of digits`)
  }

  return raw.toLowerCase()
}

function parseAddress(value, label) {
  const raw = requireValue(value, label).trim()
  if (!/^0x[0-9a-fA-F]{40}$/.test(raw)) {
    throw new Error(`${label} must be a valid 0x-prefixed address`)
  }

  return raw
}

function parseBytes32(value, label) {
  const raw = parseHex(value, label)
  if (raw.length !== 66) {
    throw new Error(`${label} must be exactly 32 bytes`)
  }

  return raw
}

function parseTimestamp(value, label) {
  const raw = requireValue(value, label).trim()
  if (/^\d+$/.test(raw)) {
    return BigInt(raw)
  }

  const millis = Date.parse(raw)
  if (!Number.isFinite(millis)) {
    throw new Error(`${label} must be a unix timestamp in seconds or an ISO-8601 string`)
  }

  return BigInt(Math.floor(millis / 1000))
}

function hexToBytes(value) {
  const normalized = parseHex(value, 'hex').slice(2)
  return Uint8Array.from(normalized.match(/.{2}/g).map((byte) => Number.parseInt(byte, 16)))
}

function leBytesToBigInt(bytes) {
  let value = 0n
  for (let index = bytes.length - 1; index >= 0; index -= 1) {
    value = (value << 8n) | BigInt(bytes[index])
  }
  return value
}

function parseTallyPublicKey(value) {
  const bytes = hexToBytes(requireValue(value, 'tally public key'))
  if (bytes.length !== FR_BYTES * 2) {
    throw new Error('tally public key must be exactly 64 bytes (x||y little-endian)')
  }

  return {
    x: leBytesToBigInt(bytes.slice(0, FR_BYTES)),
    y: leBytesToBigInt(bytes.slice(FR_BYTES)),
    hex: `0x${Buffer.from(bytes).toString('hex')}`,
  }
}

async function preflightVerifierArtifacts(options, candidateCount) {
  if (options.mockVerifier) {
    return null
  }

  const verifierSourcePath = path.resolve(requireValue(options.verifierSource, 'verifier source path'))
  const verifierSource = await fs.readFile(verifierSourcePath, 'utf8')
  const verifierPublicInputCount = parseVerifierPublicInputCount(verifierSource)
  const expectedVerifierPublicInputCount = expectedGroth16PublicInputCount(candidateCount)

  if (verifierPublicInputCount !== expectedVerifierPublicInputCount) {
    throw new Error(
      `Verifier.sol nPub=${verifierPublicInputCount} does not match expected ${expectedVerifierPublicInputCount} for candidateCount=${candidateCount}`,
    )
  }

  let voteKeysCandidateCount = null
  if (options.voteKeysBundlePath) {
    const voteKeysBundle = await fs.readFile(path.resolve(options.voteKeysBundlePath))
    voteKeysCandidateCount = buildGroth16ArtifactIntegrity({
      candidateCount,
      voteKeysBundle,
      verifierSource,
    }).voteKeysCandidateCount
  }

  console.log(
    `[deploy-localhost] Verifier preflight OK (nPub=${verifierPublicInputCount}, expected=${expectedVerifierPublicInputCount}${voteKeysCandidateCount === null ? '' : `, vote-keys K=${voteKeysCandidateCount}`})`,
  )

  return {
    verifierPublicInputCount,
    voteKeysCandidateCount,
  }
}

async function loadCommonSources() {
  const files = ['BJJ.sol', 'IGroth16Verifier.sol', 'MockGroth16Verifier.sol', 'VotingContract.sol']
  const entries = await Promise.all(files.map(async (file) => {
    const fullPath = path.join(generatedContractsDir, file)
    return [`./${file}`, { content: await fs.readFile(fullPath, 'utf8') }]
  }))

  return Object.fromEntries(entries)
}

function compileContracts(sources) {
  const input = {
    language: 'Solidity',
    sources,
    settings: {
      optimizer: { enabled: true, runs: 200 },
      viaIR: true,
      outputSelection: {
        '*': {
          '*': ['abi', 'evm.bytecode'],
        },
      },
    },
  }

  const output = JSON.parse(solc.compile(JSON.stringify(input)))
  const hardErrors = (output.errors ?? []).filter((entry) => entry.severity === 'error')
  if (hardErrors.length > 0) {
    throw new Error(hardErrors.map((entry) => entry.formattedMessage).join('\n\n'))
  }

  return output.contracts
}

async function buildArtifacts(options) {
  const sources = await loadCommonSources()

  if (!options.mockVerifier) {
    const verifierSourcePath = path.resolve(requireValue(options.verifierSource, 'verifier source path'))
    sources['./GeneratedGroth16Verifier.sol'] = { content: await fs.readFile(verifierSourcePath, 'utf8') }
  }

  const contracts = compileContracts(sources)
  const votingArtifact = contracts['./VotingContract.sol'].VotingContract

  if (options.mockVerifier) {
    return {
      verifierArtifact: contracts['./MockGroth16Verifier.sol'].MockGroth16Verifier,
      verifierKind: 'mock',
      verifierSourcePath: null,
      votingArtifact,
    }
  }

  return {
    verifierArtifact: contracts['./GeneratedGroth16Verifier.sol'].Groth16Verifier,
    verifierKind: 'generated',
    verifierSourcePath: path.resolve(requireValue(options.verifierSource, 'verifier source path')),
    votingArtifact,
  }
}

async function deployContract(provider, wallet, artifact, args, label, gasPrice) {
  const startedAt = performance.now()
  const factory = new ContractFactory(artifact.abi, `0x${artifact.evm.bytecode.object}`, wallet)
  const txRequest = await factory.getDeployTransaction(...args)
  txRequest.from = wallet.address
  txRequest.gasPrice ??= gasPrice

  const estimatedGas = await provider.estimateGas(txRequest)
  txRequest.gasLimit = estimatedGas + (estimatedGas / 5n) + 200_000n

  console.log(`[deploy-localhost] Deploying ${label}...`)
  const sent = await wallet.sendTransaction(txRequest)
  console.log(`[deploy-localhost] ${label} tx: ${sent.hash}`)

  const receipt = await waitForDeploymentReceipt(provider, sent.hash, label)
  if (!receipt || receipt.status !== 1 || !receipt.contractAddress) {
    throw new Error(`${label} deployment did not complete successfully`)
  }

  console.log(`[deploy-localhost] ${label} deployed at ${receipt.contractAddress}`)
  return {
    address: receipt.contractAddress,
    receipt,
    elapsedMs: performance.now() - startedAt,
  }
}

async function waitForDeploymentReceipt(provider, txHash, label) {
  const startedAt = Date.now()
  let lastProgressAt = 0
  let lastError = null

  // Poll receipts directly: ethers waitForTransaction can timeout on local Besu
  // even when the deployment has been mined and eth_getTransactionReceipt works.
  while (Date.now() - startedAt < DEPLOYMENT_TIMEOUT_MS) {
    try {
      const receipt = await provider.getTransactionReceipt(txHash)
      if (receipt) {
        return receipt
      }
      lastError = null
    } catch (error) {
      lastError = error
    }

    const now = Date.now()
    if (now - lastProgressAt >= 30_000) {
      const blockNumber = await provider.getBlockNumber().catch(() => null)
      const blockSuffix = blockNumber === null ? '' : ` (latest block ${blockNumber})`
      console.log(`[deploy-localhost] Waiting for ${label} receipt${blockSuffix}...`)
      lastProgressAt = now
    }

    await sleep(DEPLOYMENT_POLL_MS)
  }

  const finalReceipt = await provider.getTransactionReceipt(txHash).catch(() => null)
  if (finalReceipt) {
    return finalReceipt
  }

  const errorSuffix = lastError ? ` Last RPC error: ${lastError.shortMessage || lastError.message}` : ''
  throw new Error(`${label} deployment timed out after ${DEPLOYMENT_TIMEOUT_MS}ms waiting for receipt (${txHash}).${errorSuffix}`)
}

async function main() {
  const totalStartedAt = performance.now()
  const options = parseArgs(process.argv.slice(2))
  const candidateCount = Number.isInteger(options.candidateCount) && options.candidateCount > 0
    ? options.candidateCount
    : Number.NaN
  if (!Number.isInteger(candidateCount) || candidateCount < 1) {
    throw new Error('candidate count must be a positive integer')
  }
  if (!Number.isInteger(options.threshold) || options.threshold < 1) {
    throw new Error('threshold must be a positive integer')
  }

  const rpcUrl = process.env.LOCALHOST_RPC_URL ?? process.env.BESU_RPC_URL ?? 'http://127.0.0.1:8545'
  const provider = new JsonRpcProvider(rpcUrl)
  const deployerPrivateKey = requireValue(process.env.DEPLOYER_PRIVATE_KEY, 'DEPLOYER_PRIVATE_KEY')
  const wallet = new Wallet(deployerPrivateKey, provider)
  const gasPrice = (await provider.getFeeData()).gasPrice ?? DEFAULT_GAS_PRICE

  const owner = options.owner ? parseAddress(options.owner, 'owner') : wallet.address
  const electionId = parseUint256(options.electionId, 'election id')
  const merkleRoot = parseUint256(options.merkleRoot, 'merkle root')
  const snapshotHash = parseBytes32(options.snapshotHash, 'snapshot hash')
  const tallyPublicKey = parseTallyPublicKey(options.tallyPublicKey)
  const votingStartsAt = parseTimestamp(options.votingStartsAt, 'voting start')
  const votingEndsAt = parseTimestamp(options.votingEndsAt, 'voting end')
  const authorities = options.authorities.length > 0 ? options.authorities : [wallet.address]

  if (options.threshold > authorities.length) {
    throw new Error('threshold cannot be greater than the number of authorities')
  }

  const verifierPreflight = await preflightVerifierArtifacts(options, candidateCount)

  console.log(`[deploy-localhost] Using RPC ${rpcUrl}`)
  console.log(`[deploy-localhost] Deployer ${wallet.address}`)
  console.log('[deploy-localhost] Compiling contracts...')

  const compileStartedAt = performance.now()
  const artifacts = await buildArtifacts(options)
  const compileMs = performance.now() - compileStartedAt
  const verifierArgs = options.mockVerifier
    ? [BigInt(5 + 4 * candidateCount), options.mockAccept]
    : []

  const verifier = await deployContract(
    provider,
    wallet,
    artifacts.verifierArtifact,
    verifierArgs,
    options.mockVerifier ? 'MockGroth16Verifier' : 'Groth16Verifier',
    gasPrice,
  )

  const votingContract = await deployContract(
    provider,
    wallet,
    artifacts.votingArtifact,
    [
      owner,
      verifier.address,
      electionId,
      merkleRoot,
      snapshotHash,
      BigInt(candidateCount),
      tallyPublicKey.x,
      tallyPublicKey.y,
      votingStartsAt,
      votingEndsAt,
      BigInt(options.threshold),
      authorities,
    ],
    'VotingContract',
    gasPrice,
  )

  const networkInfo = await provider.getNetwork()
  const deployment = {
    chainId: networkInfo.chainId.toString(),
    deployer: wallet.address,
    owner,
    verifierKind: artifacts.verifierKind,
    verifierAddress: verifier.address,
    votingContractAddress: votingContract.address,
    votingContractDeployment: {
      blockNumber: Number(votingContract.receipt.blockNumber),
      blockHash: votingContract.receipt.blockHash,
      txHash: votingContract.receipt.hash,
    },
    electionId: electionId.toString(),
    merkleRoot: merkleRoot.toString(),
    snapshotHash,
    candidateCount,
    votingStartsAt: votingStartsAt.toString(),
    votingEndsAt: votingEndsAt.toString(),
    threshold: options.threshold,
    authorities,
    tallyPublicKey: tallyPublicKey.hex,
    verifierSourcePath: artifacts.verifierSourcePath,
    verifierPublicInputCount: verifierPreflight?.verifierPublicInputCount ?? null,
    voteKeysCandidateCount: verifierPreflight?.voteKeysCandidateCount ?? null,
    timings: {
      totalMs: performance.now() - totalStartedAt,
      compileMs,
      deployMs: verifier.elapsedMs + votingContract.elapsedMs,
      verifierDeployMs: verifier.elapsedMs,
      votingDeployMs: votingContract.elapsedMs,
    },
  }

  if (options.output) {
    const outputPath = path.resolve(options.output)
    await fs.mkdir(path.dirname(outputPath), { recursive: true })
    await fs.writeFile(outputPath, `${JSON.stringify(deployment, null, 2)}\n`, 'utf8')
  }

  console.log(JSON.stringify(deployment, null, 2))
}

await main()

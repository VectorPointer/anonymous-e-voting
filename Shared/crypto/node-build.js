import { createHash } from 'node:crypto'
import { access, readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { FIXED_CRYPTO_BUILD_SPEC } from './protocol.js'
import { parseVoteKeysBundleCandidateCount } from './zk-artifacts.js'

const FR_BYTES = 32

async function pathExists(filePath) {
  try {
    await access(filePath)
    return true
  } catch {
    return false
  }
}

function computeSpecId(spec) {
  const digest = createHash('sha256')
    .update(JSON.stringify(spec))
    .digest('hex')
    .slice(0, 16)
  return `k${spec.candidateCount}-d${spec.merkleTreeDepth}-p${spec.votesPerVoter}-z${spec.protocolFingerprint}-${digest}`
}

async function computeProtocolFingerprint(workspaceRoot) {
  const candidatePaths = [
    path.join(workspaceRoot, 'Circuit-ZK', 'crypto-core', 'src', 'hash.rs'),
    path.join(workspaceRoot, 'Circuit-ZK', 'crypto-core', 'Cargo.toml'),
    path.join(workspaceRoot, 'Circuit-ZK', 'Cargo.lock'),
    path.join(workspaceRoot, 'Circuit-ZK', 'crypto-core', 'Cargo.lock'),
  ]

  const existingPaths = []
  for (const filePath of candidatePaths) {
    if (await pathExists(filePath)) {
      existingPaths.push(filePath)
    }
  }

  const sources = await Promise.all(existingPaths.map((filePath) => readFile(filePath, 'utf8')))

  return createHash('sha256')
    .update(sources.join('\n--fingerprint-boundary--\n'))
    .digest('hex')
    .slice(0, 12)
}

async function computeFixedCryptoSpecId({
  workspaceRoot,
}) {
  return computeSpecId({
    ...FIXED_CRYPTO_BUILD_SPEC,
    protocolFingerprint: await computeProtocolFingerprint(workspaceRoot),
  })
}

export async function resolveFixedCryptoSpecId({ workspaceRoot }) {
  return computeFixedCryptoSpecId({ workspaceRoot })
}

function describeBuildSpec(spec) {
  return `candidateCount=${spec.candidateCount}, merkleTreeDepth=${spec.merkleTreeDepth}, votesPerVoter=${spec.votesPerVoter}`
}

function readPublicKeyFromTallyKeyPair(keyPairBytes) {
  if (!(keyPairBytes instanceof Uint8Array) || keyPairBytes.length <= FR_BYTES) {
    throw new Error('crypto-core tally keypair is malformed')
  }

  return keyPairBytes.slice(FR_BYTES)
}

function disposeIfPossible(value) {
  if (value && typeof value === 'object' && 'free' in value && typeof value.free === 'function') {
    value.free()
  }
}

function inspectPrebuiltCryptoRuntime(runtime) {
  const tally = new runtime.Tally()
  let census = null
  let merklePath = null

  try {
    const tallyKeyPair = tally.generateKeyPair()
    const publicKey = readPublicKeyFromTallyKeyPair(tallyKeyPair)
    const voteKeysBundle = runtime.VoteSetup.create(publicKey)
    const candidateCount = parseVoteKeysBundleCandidateCount(voteKeysBundle)
    const votesPerVoter = Number(runtime.VoteSetup.votesPerVoter())

    const dummyCommitment = new Uint8Array(FR_BYTES)
    dummyCommitment[0] = 1
    census = runtime.Census.create(dummyCommitment)
    merklePath = census.getPath(0)

    return {
      candidateCount,
      merkleTreeDepth: Number(merklePath.depth()),
      votesPerVoter,
    }
  } finally {
    disposeIfPossible(merklePath)
    disposeIfPossible(census)
    disposeIfPossible(tally)
  }
}

function assertFixedCryptoBuildSpec(runtime) {
  const actualSpec = inspectPrebuiltCryptoRuntime(runtime)

  if (
    actualSpec.candidateCount !== FIXED_CRYPTO_BUILD_SPEC.candidateCount
    || actualSpec.merkleTreeDepth !== FIXED_CRYPTO_BUILD_SPEC.merkleTreeDepth
    || actualSpec.votesPerVoter !== FIXED_CRYPTO_BUILD_SPEC.votesPerVoter
  ) {
    throw new Error(
      `prebuilt crypto-core runtime is stale (${describeBuildSpec(actualSpec)}). `
      + `Expected ${describeBuildSpec(FIXED_CRYPTO_BUILD_SPEC)}. `
      + 'Run `npm --prefix ./Circuit-ZK run setup` to regenerate pkg/node and pkg/web.',
    )
  }
}

export async function loadPrebuiltCryptoCore({ workspaceRoot }) {
  const nodeDir = path.join(workspaceRoot, 'Circuit-ZK', 'crypto-core', 'pkg', 'node')
  const entryFile = path.join(nodeDir, 'crypto_core.js')

  if (!await pathExists(entryFile)) {
    throw new Error(
      `prebuilt crypto-core runtime not found at ${entryFile}. Run npm --prefix ./Circuit-ZK run setup to generate pkg/node first.`,
    )
  }

  const cacheBust = (await stat(entryFile)).mtimeMs
  const runtime = await import(`${pathToFileURL(entryFile).href}?v=${cacheBust}`)
  assertFixedCryptoBuildSpec(runtime)
  return runtime
}

import { createHash } from 'node:crypto'
import { access, copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Worker } from 'node:worker_threads'
import { env } from '../../config/env.js'
import {
  loadPrebuiltCryptoCore as loadSharedPrebuiltCryptoCore,
  resolveFixedCryptoSpecId as resolveSharedFixedCryptoSpecId,
} from '../../../../Shared/crypto/node-build.js'

const WORKSPACE_ROOT = path.resolve(process.cwd(), '..')
const PREBUILT_CRYPTO_CORE_DIR = path.join(WORKSPACE_ROOT, 'Circuit-ZK', 'crypto-core', 'pkg')
const PUBLIC_ARTIFACTS_ROUTE_PREFIX = '/artifacts/'
const PUBLIC_ARTIFACTS_DIR = env.ARTIFACTS_DIR
  ? path.resolve(env.ARTIFACTS_DIR)
  : path.resolve(process.cwd(), 'public-artifacts')

const FR_BYTES = 32
let fixedCryptoSpecIdPromise: Promise<string> | null = null
let prebuiltCryptoCorePromise: Promise<CryptoCoreNodeModule> | null = null

interface CensusMerklePath {
  commitment(): Uint8Array
  merkleRoot(): Uint8Array
  siblingsFlat(): Uint8Array
  pathIndices(): Uint8Array
  free?: () => void
}

interface CensusHandle {
  root(): Uint8Array
  leafCount(): number
  getPath(leafIndex: number): CensusMerklePath
  free?: () => void
}

interface CryptoCoreNodeModule {
  Census: { create(commitmentsFlat: Uint8Array): CensusHandle }
  Tally: new () => { generateKeyPair(): Uint8Array }
  VoteSetup: { create(tallyPkBytes: Uint8Array): Uint8Array }
  Contract: { generateVerifier(voteKeysBundle: Uint8Array): Uint8Array }
}

export type { CensusHandle, CensusMerklePath }

export interface PublishedArtifact {
  relativeUrl: string
  sha256: string
}

function normaliseRelativeUrl(filePath: string): string {
  return `${PUBLIC_ARTIFACTS_ROUTE_PREFIX}${path.relative(PUBLIC_ARTIFACTS_DIR, filePath).split(path.sep).join('/')}`
}

function normalisePublishedAssetPath(assetRef: string): string {
  const trimmed = assetRef.trim()
  if (!trimmed) {
    throw new Error('assetRef is required')
  }

  if (/^https?:\/\//.test(trimmed)) {
    return new URL(trimmed).pathname
  }

  return trimmed
}

function hashBytes(bytes: Uint8Array): string {
  return `0x${createHash('sha256').update(bytes).digest('hex')}`
}

export function encodeHex(bytes: Uint8Array): string {
  return `0x${Buffer.from(bytes).toString('hex')}`
}

export function resolvePublishedArtifactPath(assetRef: string): string {
  const assetPath = normalisePublishedAssetPath(assetRef)
  if (!assetPath.startsWith(PUBLIC_ARTIFACTS_ROUTE_PREFIX)) {
    throw new Error(`assetRef must point inside ${PUBLIC_ARTIFACTS_ROUTE_PREFIX}: ${assetRef}`)
  }

  return path.join(PUBLIC_ARTIFACTS_DIR, assetPath.slice(PUBLIC_ARTIFACTS_ROUTE_PREFIX.length))
}

export async function publishedArtifactExists(assetRef: string): Promise<boolean> {
  try {
    await access(resolvePublishedArtifactPath(assetRef))
    return true
  } catch {
    return false
  }
}

export function deriveSiblingPublishedAssetRef(assetRef: string, fileName: string): string {
  const assetPath = normalisePublishedAssetPath(assetRef)
  const lastSlash = assetPath.lastIndexOf('/')
  if (lastSlash < 0) {
    throw new Error(`assetRef must include a file path: ${assetRef}`)
  }

  return `${assetPath.slice(0, lastSlash + 1)}${fileName}`
}

export async function readPublishedBinaryFile(assetRef: string): Promise<Uint8Array> {
  return readFile(resolvePublishedArtifactPath(assetRef))
}

export async function readPublishedTextFile(assetRef: string): Promise<string> {
  return readFile(resolvePublishedArtifactPath(assetRef), 'utf8')
}

export async function resolveFixedCryptoSpecId(): Promise<string> {
  if (!fixedCryptoSpecIdPromise) {
    fixedCryptoSpecIdPromise = resolveSharedFixedCryptoSpecId({ workspaceRoot: WORKSPACE_ROOT })
      .catch((error) => {
        fixedCryptoSpecIdPromise = null
        throw error
      })
  }

  return fixedCryptoSpecIdPromise
}

export async function loadPrebuiltCryptoCoreNodeModule(): Promise<CryptoCoreNodeModule> {
  if (!prebuiltCryptoCorePromise) {
    prebuiltCryptoCorePromise = loadSharedPrebuiltCryptoCore({ workspaceRoot: WORKSPACE_ROOT })
      .then((runtime) => runtime as CryptoCoreNodeModule)
      .catch((error) => {
        prebuiltCryptoCorePromise = null
        throw error
      })
  }

  return prebuiltCryptoCorePromise
}

export function resolvePrebuiltCryptoCoreWebDir(): string {
  return path.join(PREBUILT_CRYPTO_CORE_DIR, 'web')
}

export async function publishFile(sourceFile: string, destinationParts: string[]): Promise<PublishedArtifact> {
  const destinationFile = path.join(PUBLIC_ARTIFACTS_DIR, ...destinationParts)
  await mkdir(path.dirname(destinationFile), { recursive: true })
  await copyFile(sourceFile, destinationFile)

  const bytes = await readFile(destinationFile)
  return {
    relativeUrl: normaliseRelativeUrl(destinationFile),
    sha256: hashBytes(bytes),
  }
}

export async function writePublishedFile(
  bytes: Uint8Array | string,
  destinationParts: string[],
): Promise<PublishedArtifact> {
  const destinationFile = path.join(PUBLIC_ARTIFACTS_DIR, ...destinationParts)
  await mkdir(path.dirname(destinationFile), { recursive: true })

  if (typeof bytes === 'string') {
    await writeFile(destinationFile, bytes, 'utf8')
    return {
      relativeUrl: normaliseRelativeUrl(destinationFile),
      sha256: hashBytes(new TextEncoder().encode(bytes)),
    }
  }

  await writeFile(destinationFile, bytes)
  return {
    relativeUrl: normaliseRelativeUrl(destinationFile),
    sha256: hashBytes(bytes),
  }
}

interface VoteSetupWorkerResult {
  voteKeysBundle: Uint8Array
  verifierSource: string
  tallyPublicKeyHex: string
}

type WorkerMessage =
  | { ok: true; voteKeysBundleHex: string; verifierSource: string; tallyPublicKeyHex: string }
  | { ok: false; error: string }

export function runVoteSetupWorker(publicKeyHex?: string): Promise<VoteSetupWorkerResult> {
  const workerUrl = new URL('./vote-setup-worker.mjs', import.meta.url)
  return new Promise((resolve, reject) => {
    const worker = new Worker(fileURLToPath(workerUrl), { workerData: { publicKeyHex } })
    worker.once('message', (msg: WorkerMessage) => {
      if (msg.ok) {
        resolve({
          voteKeysBundle: Buffer.from(msg.voteKeysBundleHex, 'hex'),
          verifierSource: msg.verifierSource,
          tallyPublicKeyHex: msg.tallyPublicKeyHex,
        })
      } else {
        reject(new Error(msg.error))
      }
    })
    worker.once('error', reject)
    worker.once('exit', (code) => {
      if (code !== 0) reject(new Error(`vote-setup-worker exited with code ${code}`))
    })
  })
}

export function splitKeypairBytes(keypairBytes: Uint8Array): { secretKey: Uint8Array; publicKey: Uint8Array } {
  if (keypairBytes.length <= FR_BYTES) {
    throw new Error('crypto-core tally keypair is malformed')
  }

  return {
    secretKey: keypairBytes.slice(0, FR_BYTES),
    publicKey: keypairBytes.slice(FR_BYTES),
  }
}

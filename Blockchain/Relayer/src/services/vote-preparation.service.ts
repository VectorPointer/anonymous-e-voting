import { normalizeHex } from '../../../../Shared/crypto/hex.js'
import { CryptoCoreUnavailableError, InvalidPayloadError, RelayerError, VerificationError } from '../domain/errors.js'
import type { VoteContractCallExport, VoteSubmissionPayload } from '../types/votePacket.js'
import { buildVoteProofBundle } from '../utils/vote-bundle.js'
import { getErrorMessage } from '../utils/error-message.js'
import { getCryptoCoreRuntime } from './crypto-core-loader.service.js'

export interface VotePreparationOptions {
  loadRuntime?: () => Promise<unknown>
  /**
   * Raw bytes of the election `vote-keys.bundle` used to run the
   * Groth16 verifier off-chain. When null the relayer skips the ZK
   * verification and only reconstructs the contract call, leaving
   * the cryptographic check to the on-chain verifier.
   */
  voteKeysBundle: Uint8Array | null
}

interface CryptoCoreVotePacket {
  exportContractCall(): string
  free?(): void
}

interface CryptoCoreVotePacketConstructor {
  new (bundle: Uint8Array): CryptoCoreVotePacket
  fromBundle?: (bundle: Uint8Array) => CryptoCoreVotePacket
}

interface CryptoCoreVoteRuntime {
  VotePacket?: CryptoCoreVotePacketConstructor
  Vote?: {
    verifyBundle?: (votePacket: CryptoCoreVotePacket, voteKeysBundle: Uint8Array) => boolean
  }
}

function validateHexString(value: unknown, label: string): string {
  if (typeof value !== 'string') {
    throw new Error(`${label} must be a string`)
  }
  return normalizeHex(value, label)
}

function parseContractCallExport(raw: unknown): VoteContractCallExport {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Contract call export must be an object')
  }
  const record = raw as Record<string, unknown>
  if (!Array.isArray(record.publicInputs) || record.publicInputs.length < 3) {
    throw new Error('Contract call export.publicInputs must be a non-empty array')
  }

  const proof = record.proof
  if (!proof || typeof proof !== 'object' || Array.isArray(proof)) {
    throw new Error('Contract call export.proof must be an object')
  }

  const proofRecord = proof as Record<string, unknown>
  const a = proofRecord.A
  const b = proofRecord.B
  const c = proofRecord.C

  if (!Array.isArray(a) || a.length !== 2
    || !Array.isArray(b) || b.length !== 2
    || !Array.isArray(c) || c.length !== 2) {
    throw new Error('Contract call export.proof has an invalid shape')
  }
  if (!Array.isArray(b[0]) || b[0].length !== 2 || !Array.isArray(b[1]) || b[1].length !== 2) {
    throw new Error('Contract call export.proof.B has an invalid shape')
  }

  return {
    publicInputs: record.publicInputs.map((value, index) => validateHexString(value, `publicInputs[${index}]`)),
    proof: {
      A: [validateHexString(a[0], 'proof.A[0]'), validateHexString(a[1], 'proof.A[1]')],
      B: [
        [validateHexString(b[0][0], 'proof.B[0][0]'), validateHexString(b[0][1], 'proof.B[0][1]')],
        [validateHexString(b[1][0], 'proof.B[1][0]'), validateHexString(b[1][1], 'proof.B[1][1]')],
      ],
      C: [validateHexString(c[0], 'proof.C[0]'), validateHexString(c[1], 'proof.C[1]')],
    },
  }
}

function requireVoteRuntime(runtime: unknown): CryptoCoreVoteRuntime {
  if (!runtime || typeof runtime !== 'object') {
    throw new CryptoCoreUnavailableError('crypto-core runtime did not load a valid module object')
  }
  return runtime as CryptoCoreVoteRuntime
}

function requireVotePacketConstructor(runtime: CryptoCoreVoteRuntime): CryptoCoreVotePacketConstructor {
  if (typeof runtime.VotePacket !== 'function') {
    throw new CryptoCoreUnavailableError('crypto-core runtime does not expose VotePacket')
  }
  return runtime.VotePacket
}

function buildSerializedVoteBundle(payload: VoteSubmissionPayload): Uint8Array {
  try {
    return buildVoteProofBundle(payload)
  } catch (error) {
    if (error instanceof RelayerError) throw error
    throw new InvalidPayloadError(`Failed to serialize vote proof bundle: ${getErrorMessage(error)}`)
  }
}

function createVotePacket(
  VotePacket: CryptoCoreVotePacketConstructor,
  bundle: Uint8Array,
): CryptoCoreVotePacket {
  try {
    return typeof VotePacket.fromBundle === 'function'
      ? VotePacket.fromBundle(bundle)
      : new VotePacket(bundle)
  } catch (error) {
    if (error instanceof RelayerError) throw error
    throw new InvalidPayloadError(`VotePacket rejected the canonical vote payload: ${getErrorMessage(error)}`)
  }
}

function verifyVotePacket(
  runtime: CryptoCoreVoteRuntime,
  votePacket: CryptoCoreVotePacket,
  voteKeysBundle: Uint8Array | null,
): void {
  if (voteKeysBundle === null) {
    return
  }

  const verifier = runtime.Vote?.verifyBundle
  if (typeof verifier !== 'function') {
    throw new CryptoCoreUnavailableError(
      'crypto-core runtime does not expose Vote.verifyBundle; rebuild crypto-core to enable off-chain verification',
    )
  }

  let isValid: boolean
  try {
    isValid = verifier(votePacket, voteKeysBundle)
  } catch (error) {
    if (error instanceof RelayerError) throw error
    throw new CryptoCoreUnavailableError(`Vote.verifyBundle() failed: ${getErrorMessage(error)}`)
  }

  if (!isValid) {
    throw new VerificationError('Groth16 verification failed off-chain; rejecting before gas spend')
  }
}

function exportContractCall(votePacket: CryptoCoreVotePacket): VoteContractCallExport {
  let rawExport: string
  try {
    rawExport = votePacket.exportContractCall()
  } catch (error) {
    if (error instanceof RelayerError) throw error
    throw new InvalidPayloadError(
      `VotePacket.exportContractCall() rejected the zero-knowledge proof: ${getErrorMessage(error)}`,
    )
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(rawExport) as unknown
  } catch (error) {
    throw new CryptoCoreUnavailableError(
      `crypto-core returned malformed JSON from VotePacket.exportContractCall(): ${getErrorMessage(error)}`,
    )
  }

  try {
    return parseContractCallExport(parsed)
  } catch (error) {
    if (error instanceof RelayerError) throw error
    throw new CryptoCoreUnavailableError(
      `crypto-core returned an invalid contract call export: ${getErrorMessage(error)}`,
    )
  }
}

function releaseVotePacket(votePacket: CryptoCoreVotePacket): void {
  try {
    votePacket.free?.()
  } catch (error) {
    console.warn('[relayer] VotePacket.free() failed:', error)
  }
}

/**
 * Reconstruct the canonical VotePacket inside crypto-core, optionally
 * verify the Groth16 proof off-chain, and produce the publicInputs +
 * proof tuple expected by the canonical on-chain VotingContract.
 *
 * Off-chain verification is skipped silently when no vote-keys bundle
 * is configured, which lets the relayer operate as a thin adapter
 * during local development while keeping the production path fully
 * verified before spending gas.
 */
export async function prepareVoteSubmission(
  payload: VoteSubmissionPayload,
  options: VotePreparationOptions,
): Promise<VoteContractCallExport> {
  const bundle = buildSerializedVoteBundle(payload)

  let runtimeModule: unknown
  try {
    runtimeModule = await (options.loadRuntime ?? getCryptoCoreRuntime)()
  } catch (error) {
    if (error instanceof RelayerError) throw error
    throw new CryptoCoreUnavailableError(`crypto-core runtime failed to load: ${getErrorMessage(error)}`)
  }

  const runtime = requireVoteRuntime(runtimeModule)
  const VotePacket = requireVotePacketConstructor(runtime)
  const votePacket = createVotePacket(VotePacket, bundle)

  try {
    verifyVotePacket(runtime, votePacket, options.voteKeysBundle)
    return exportContractCall(votePacket)
  } finally {
    releaseVotePacket(votePacket)
  }
}

import * as electionsClient from '../clients/electionsClient'
import * as relayerClient from '../clients/relayerClient'
import {
  buildVoteSubmission,
  fetchVoteKeysBundle,
  loadCryptoCoreRuntime,
} from 'crypto-core/web'
import {
  loadIdentity,
  loadMerklePath,
  saveReceipt,
} from '../lib/storage'
import { resolveCryptoCoreArtifacts, resolvePublicArtifactUrl } from '../lib/publicArtifactUrls'
import { deriveProtocolElectionId } from '../../../Shared/crypto/hex.js'
import type { Result } from '../lib/result'
import type { VoteReceipt, VoteSubmissionPayload } from '../types'

export interface CastVoteInput {
  portalElectionId: string
  selectedOption: number
  pin: string
  onProgress?: (progress: CastVoteProgress) => void
}

export type CastVoteProgressStep = 'preparing' | 'proving' | 'verifying' | 'submitting'

export interface CastVoteProgress {
  step: CastVoteProgressStep
  title: string
  detail: string
}

export interface PreparedBallot {
  relayerUrl: string
  portalElectionId: string
  payload: VoteSubmissionPayload
}

function toRelayerVoteSubmissionPayload(
  portalElectionId: string,
  payload: {
    specVersion: VoteSubmissionPayload['specVersion']
    merkleRoot: string
    nullifier: string
    tallyPublicKey: string
    ciphertexts: VoteSubmissionPayload['ciphertexts']
    zkProof: string
  },
): VoteSubmissionPayload {
  return {
    specVersion: payload.specVersion,
    portalElectionId,
    merkleRoot: payload.merkleRoot,
    nullifier: payload.nullifier,
    tallyPublicKey: payload.tallyPublicKey,
    ciphertexts: payload.ciphertexts,
    zkProof: payload.zkProof,
  }
}

function reportProgress(input: CastVoteInput, progress: CastVoteProgress): void {
  input.onProgress?.(progress)
}

export async function prepareBallot(input: CastVoteInput): Promise<Result<PreparedBallot>> {
  try {
    reportProgress(input, {
      step: 'preparing',
      title: 'Preparing your secure ballot',
      detail: 'Loading the election bundle, local identity, Merkle witness and public vote encryption data.',
    })

    const bundleResult = await electionsClient.getElectionPublicBundle(input.portalElectionId)
    if (!bundleResult.ok) {
      return { ok: false, error: new Error(bundleResult.error.message) }
    }

    if (bundleResult.value.state !== 'VOTING') {
      return {
        ok: false,
        error: new Error('Voting is not open for this election yet.'),
      }
    }

    const now = Date.now()
    const openAt = Date.parse(bundleResult.value.openTime)
    const closeAt = Date.parse(bundleResult.value.closeTime)
    if (!Number.isFinite(openAt) || !Number.isFinite(closeAt) || now < openAt || now > closeAt) {
      return {
        ok: false,
        error: new Error('Voting is outside the configured voting window for this election.'),
      }
    }

    if (!bundleResult.value.merkleRoot) {
      return {
        ok: false,
        error: new Error('Voting is not available yet because the frozen census has not been published.'),
      }
    }

    if (bundleResult.value.candidateCount < bundleResult.value.options.length) {
      return {
        ok: false,
        error: new Error('The election bundle is inconsistent: the fixed ballot is smaller than the published candidate list.'),
      }
    }

    if (!Number.isInteger(input.selectedOption) || input.selectedOption < 0 || input.selectedOption >= bundleResult.value.options.length) {
      return {
        ok: false,
        error: new Error('The selected option is not valid for this election.'),
      }
    }

    const pathResult = await loadMerklePath(input.portalElectionId)
    if (!pathResult.ok) {
      return {
        ok: false,
        error: new Error('Merkle path not found. Please go back and fetch your Merkle path first.'),
      }
    }

    const cryptoRuntime = await loadCryptoCoreRuntime(
      resolveCryptoCoreArtifacts(bundleResult.value.artifactsConfig.cryptoCore),
    )
    const identityBlobResult = await loadIdentity(input.portalElectionId)
    if (!identityBlobResult.ok) {
      return { ok: false, error: identityBlobResult.error }
    }

    const voteKeysBundle = await fetchVoteKeysBundle(
      resolvePublicArtifactUrl(bundleResult.value.artifactsConfig.voteKeysBundleUrl),
      bundleResult.value.artifactsConfig.voteKeysBundleHash,
    )

    reportProgress(input, {
      step: 'proving',
      title: 'Generating the zero-knowledge proof',
      detail: 'The browser is encrypting your ballot and proving locally that it is valid without revealing your choice.',
    })

    reportProgress(input, {
      step: 'verifying',
      title: 'Verifying the proof locally',
      detail: 'Before anything leaves the browser, the generated vote packet is checked again against the public election package.',
    })

    const rawPayload = buildVoteSubmission(cryptoRuntime, {
      sealedIdentity: identityBlobResult.value,
      pin: input.pin,
      protocolElectionId: deriveProtocolElectionId(bundleResult.value.portalElectionId),
      merklePath: pathResult.value,
      voteKeysBundle,
      specVersion: bundleResult.value.specVersion,
      // The fixed MAX_* circuit expects the full ballot width; crypto-core leaves
      // the non-existent election slots at 0 beyond the real options list.
      candidateCount: bundleResult.value.candidateCount,
      selectedOption: input.selectedOption,
    })

    const payload = toRelayerVoteSubmissionPayload(input.portalElectionId, rawPayload)

    return {
      ok: true,
      value: { relayerUrl: bundleResult.value.relayerUrl, portalElectionId: input.portalElectionId, payload },
    }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error : new Error('Ballot preparation failed'),
    }
  }
}

export async function submitBallot(
  prepared: PreparedBallot,
  onProgress?: (progress: CastVoteProgress) => void,
): Promise<Result<VoteReceipt>> {
  try {
    onProgress?.({
      step: 'submitting',
      title: 'Submitting your encrypted vote',
      detail: 'The relayer is receiving the ciphertexts, nullifier and proof, then queueing the vote for blockchain broadcast.',
    })

    const submissionResult = await relayerClient.submitVote(prepared.relayerUrl, prepared.payload)
    if (!submissionResult.ok) {
      return { ok: false, error: new Error(submissionResult.error.message) }
    }

    const receipt: VoteReceipt = {
      portalElectionId: prepared.portalElectionId,
      nullifier: prepared.payload.nullifier,
      merkleRoot: prepared.payload.merkleRoot,
      receiptId: submissionResult.value.receiptId,
      acceptedAt: submissionResult.value.acceptedAt,
      txHash: submissionResult.value.txHash,
      signature: submissionResult.value.signature,
    }

    const receiptResult = await saveReceipt(receipt)
    if (!receiptResult.ok) {
      return {
        ok: false,
        error: new Error('Vote accepted, but the local receipt could not be stored on this device.'),
      }
    }

    return { ok: true, value: receipt }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error : new Error('Vote submission failed'),
    }
  }
}

export async function castVote(input: CastVoteInput): Promise<Result<VoteReceipt>> {
  const prepareResult = await prepareBallot(input)
  if (!prepareResult.ok) return prepareResult
  return submitBallot(prepareResult.value, input.onProgress)
}

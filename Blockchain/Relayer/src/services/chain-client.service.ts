import { ethers } from 'ethers'
import { VOTING_CONTRACT_ABI } from '../../../../Shared/crypto/voting-contract.js'
import { BlockchainRejectedError, BlockchainUnavailableError } from '../domain/errors.js'
import type { ChainConfig, ChainRef } from '../domain/types.js'
import type { VoteContractCallExport } from '../types/votePacket.js'

const DEFAULT_RPC_TIMEOUT_MS = 10_000

export interface BlockchainSubmissionResult {
  readonly txHash: string
}

export interface SignedVoteTransaction {
  readonly txHash: string
  readonly rawTransaction: string
  readonly nonce: number
}

export type VoteConfirmationResult =
  | { status: 'confirmed'; blockNumber: number; error: null }
  | { status: 'reverted'; blockNumber: number | null; error: string }
  | { status: 'pending'; blockNumber: null; error: null }

type ProofTuple = [
  [bigint, bigint],
  [[bigint, bigint], [bigint, bigint]],
  [bigint, bigint],
]

export interface ChainClientDependencies {
  readonly chain: ChainConfig
  readonly relayerPrivateKey: string
}

export function getSignerAddressForPrivateKey(privateKey: string): string {
  return new ethers.Wallet(privateKey).address
}

/**
 * Operational adapter for one EVM network. Owns the provider, signer
 * and contract cache for a single `chainRef`. Stateless w.r.t.
 * elections — callers pass the `electionAddress` for every operation —
 * so the same client serves every election that lives on this chain
 * (free tier) without forcing a singleton runtime.
 */
export class ChainClient {
  readonly chainRef: ChainRef
  readonly chainId: number
  private readonly provider: ethers.JsonRpcProvider
  private readonly signer: ethers.Wallet
  private readonly contracts = new Map<string, ethers.Contract>()

  constructor(deps: ChainClientDependencies) {
    this.chainRef = deps.chain.chainRef
    this.chainId = deps.chain.chainId
    const staticNetwork = ethers.Network.from(deps.chain.chainId)
    this.provider = new ethers.JsonRpcProvider(deps.chain.rpcUrl, staticNetwork, { staticNetwork })
    this.signer = new ethers.Wallet(deps.relayerPrivateKey, this.provider)
  }

  /**
   * Releases the underlying RPC connection. Called when the runtime
   * manager retires a chain so we do not leak sockets across reloads.
   */
  destroy(): void {
    this.provider.destroy()
    this.contracts.clear()
  }

  getSignerAddress(): string {
    return this.signer.address
  }

  async getChainPendingNonce(): Promise<number> {
    return withRpcTimeout(
      this.provider.getTransactionCount(this.signer.address, 'pending'),
      'get pending nonce',
    )
  }

  async getBlockNumber(): Promise<number> {
    return withRpcTimeout(this.provider.getBlockNumber(), 'get block number')
  }

  async verifyChainId(): Promise<void> {
    let rpcChainId: number
    try {
      rpcChainId = await this.readRpcChainId()
    } catch (error) {
      throw new BlockchainUnavailableError(
        `Could not verify RPC chainId for chainRef '${this.chainRef}': ${getBlockchainErrorMessage(error)}`,
      )
    }
    if (rpcChainId !== this.chainId) {
      throw new BlockchainUnavailableError(
        `RPC chainId mismatch for chainRef '${this.chainRef}': registry=${this.chainId}, rpc=${rpcChainId}`,
      )
    }
  }

  async ping(timeoutMs = 1500): Promise<boolean> {
    let timer: NodeJS.Timeout | undefined
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('ping-timeout')), timeoutMs)
    })
    try {
      await Promise.race([this.provider.getBlockNumber(), timeout])
      return true
    } catch {
      return false
    } finally {
      if (timer) clearTimeout(timer)
    }
  }

  async getSignerFundingStatus(): Promise<{ address: string; balanceWei: bigint }> {
    const address = this.signer.address
    const balanceWei = await withRpcTimeout(this.provider.getBalance(address), 'get signer balance')
    return { address, balanceWei }
  }

  async preflightVote(electionAddress: string, contractCall: VoteContractCallExport): Promise<void> {
    const contract = this.getContract(electionAddress)
    const to = await contract.getAddress()
    const data = this.encodeCastVoteData(contract, contractCall)
    try {
      await withRpcTimeout(this.provider.call({ from: this.signer.address, to, data }), 'preflight vote')
    } catch (error) {
      throw classifyBlockchainError(error, 'submission')
    }
  }

  async signVoteWithNonce(
    electionAddress: string,
    contractCall: VoteContractCallExport,
    nonce: number,
  ): Promise<SignedVoteTransaction> {
    const contract = this.getContract(electionAddress)
    const normalisedAddress = await contract.getAddress()
    const data = this.encodeCastVoteData(contract, contractCall)

    let populated: ethers.TransactionLike<string>
    try {
      populated = await withRpcTimeout(
        this.signer.populateTransaction({ to: normalisedAddress, data, nonce }),
        'populate vote transaction',
      )
    } catch (error) {
      throw await this.classifyContractCallFailure(error, normalisedAddress, data, nonce)
    }

    let rawTransaction: string
    try {
      rawTransaction = await this.signer.signTransaction(populated)
    } catch (error) {
      throw classifyBlockchainError(error, 'submission')
    }

    return { txHash: ethers.keccak256(rawTransaction), rawTransaction, nonce }
  }

  async signNonceGapFiller(nonce: number): Promise<SignedVoteTransaction> {
    let populated: ethers.TransactionLike<string>
    try {
      populated = await withRpcTimeout(
        this.signer.populateTransaction({ to: this.signer.address, value: 0n, nonce }),
        'populate nonce filler transaction',
      )
    } catch (error) {
      throw classifyBlockchainError(error, 'submission')
    }

    let rawTransaction: string
    try {
      rawTransaction = await this.signer.signTransaction(populated)
    } catch (error) {
      throw classifyBlockchainError(error, 'submission')
    }

    return { txHash: ethers.keccak256(rawTransaction), rawTransaction, nonce }
  }

  async broadcastSignedVote(rawTransaction: string, txHash: string): Promise<BlockchainSubmissionResult> {
    try {
      const response = await withRpcTimeout(this.provider.broadcastTransaction(rawTransaction), 'broadcast transaction')
      return { txHash: response.hash }
    } catch (error) {
      if (looksLikeIdempotentBroadcastError(error)) {
        return { txHash }
      }
      throw classifyBlockchainError(error, 'submission', txHash)
    }
  }

  async getTransactionConfirmation(txHash: string): Promise<VoteConfirmationResult> {
    let receipt: ethers.TransactionReceipt | null
    try {
      receipt = await withRpcTimeout(this.provider.getTransactionReceipt(txHash), 'get transaction receipt')
    } catch (error) {
      throw classifyBlockchainError(error, 'confirmation', txHash)
    }

    if (receipt === null) {
      return { status: 'pending', blockNumber: null, error: null }
    }
    if (receipt.status !== 1) {
      return {
        status: 'reverted',
        blockNumber: receipt.blockNumber ?? null,
        error: `Transaction reverted: ${txHash}`,
      }
    }
    return { status: 'confirmed', blockNumber: receipt.blockNumber, error: null }
  }

  async getVoteCount(electionAddress: string): Promise<number> {
    try {
      const raw = await withRpcTimeout(this.getContract(electionAddress).voteCount() as Promise<bigint>, 'get vote count')
      return Number(raw)
    } catch (error) {
      throw classifyBlockchainError(error, 'submission')
    }
  }

  private getContract(electionAddress: string): ethers.Contract {
    const normalised = ethers.getAddress(electionAddress)
    const cached = this.contracts.get(normalised)
    if (cached) return cached
    const contract = new ethers.Contract(normalised, VOTING_CONTRACT_ABI, this.signer)
    this.contracts.set(normalised, contract)
    return contract
  }

  private async readRpcChainId(): Promise<number> {
    const raw = await withRpcTimeout(this.provider.send('eth_chainId', []) as Promise<unknown>, 'read RPC chainId')
    if (typeof raw === 'string') {
      const parsed = raw.startsWith('0x') ? Number.parseInt(raw, 16) : Number(raw)
      if (Number.isInteger(parsed) && parsed > 0) return parsed
    }
    if (typeof raw === 'number' && Number.isInteger(raw) && raw > 0) return raw
    throw new Error(`invalid eth_chainId response: ${String(raw)}`)
  }

  private encodeCastVoteData(contract: ethers.Contract, contractCall: VoteContractCallExport): string {
    const publicInputs = contractCall.publicInputs.map((value) => BigInt(value))
    const proofTuple = toProofTuple(contractCall)
    return contract.interface.encodeFunctionData('castVote', [publicInputs, proofTuple])
  }

  private async classifyContractCallFailure(
    error: unknown,
    to: string,
    data: string,
    nonce: number,
  ): Promise<BlockchainRejectedError | BlockchainUnavailableError> {
    if (looksLikeOperationalBlockchainError(error, getBlockchainErrorMessage(error))) {
      return classifyBlockchainError(error, 'submission')
    }
    try {
      await withRpcTimeout(this.provider.call({ from: this.signer.address, to, data, nonce }), 'classify failed call')
    } catch (callError) {
      return classifyBlockchainError(callError, 'submission')
    }
    return classifyBlockchainError(error, 'submission')
  }
}

async function withRpcTimeout<T>(operation: Promise<T>, label: string, timeoutMs = DEFAULT_RPC_TIMEOUT_MS): Promise<T> {
  let timer: NodeJS.Timeout | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs}ms`)), timeoutMs)
  })
  try {
    return await Promise.race([operation, timeout])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

function toProofTuple(contractCall: VoteContractCallExport): ProofTuple {
  return [
    [BigInt(contractCall.proof.A[0]), BigInt(contractCall.proof.A[1])],
    [
      [BigInt(contractCall.proof.B[0][0]), BigInt(contractCall.proof.B[0][1])],
      [BigInt(contractCall.proof.B[1][0]), BigInt(contractCall.proof.B[1][1])],
    ],
    [BigInt(contractCall.proof.C[0]), BigInt(contractCall.proof.C[1])],
  ]
}

function classifyBlockchainError(
  error: unknown,
  phase: 'submission' | 'confirmation',
  txHash?: string,
): BlockchainRejectedError | BlockchainUnavailableError {
  const reason = getBlockchainErrorMessage(error)
  if (looksLikeOperationalBlockchainError(error, reason)) {
    return phase === 'submission'
      ? new BlockchainUnavailableError(`Blockchain RPC unavailable: ${reason}`)
      : new BlockchainUnavailableError(`Lost connection while waiting for confirmation: ${reason}`)
  }
  return phase === 'submission'
    ? new BlockchainRejectedError(`Contract rejected vote: ${reason}`)
    : new BlockchainRejectedError(`Transaction confirmation failed (${txHash ?? 'unknown tx'}): ${reason}`)
}

function getBlockchainErrorMessage(error: unknown): string {
  if (error && typeof error === 'object') {
    const record = error as {
      shortMessage?: unknown
      reason?: unknown
      message?: unknown
      info?: unknown
      error?: unknown
    }
    const candidates = [
      record.shortMessage,
      record.reason,
      getNestedBlockchainMessage(record.info),
      getNestedBlockchainMessage(record.error),
      record.message,
    ]
    for (const candidate of candidates) {
      if (typeof candidate === 'string' && candidate.trim().length > 0) {
        return candidate.trim()
      }
    }
  }
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message.trim()
  }
  return String(error)
}

function getNestedBlockchainMessage(value: unknown): string | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  if (typeof record.message === 'string' && record.message.trim().length > 0) {
    return record.message.trim()
  }
  if ('error' in record) return getNestedBlockchainMessage(record.error)
  return null
}

function looksLikeOperationalBlockchainError(error: unknown, reason: string): boolean {
  if (
    ethers.isError(error, 'NETWORK_ERROR')
    || ethers.isError(error, 'SERVER_ERROR')
    || ethers.isError(error, 'TIMEOUT')
  ) {
    return true
  }
  const lower = reason.toLowerCase()
  return (
    lower.includes('econnrefused')
    || lower.includes('econnreset')
    || lower.includes('etimedout')
    || lower.includes('timeout')
    || lower.includes('network')
    || lower.includes('could not detect network')
    || lower.includes('missing response')
    || lower.includes('socket hang up')
    || lower.includes('fetch failed')
    || lower.includes('failed to fetch')
  )
}

function looksLikeIdempotentBroadcastError(error: unknown): boolean {
  const reason = getBlockchainErrorMessage(error).toLowerCase()
  return (
    reason.includes('already known')
    || reason.includes('known transaction')
    || reason.includes('already imported')
    || reason.includes('already mined')
    || reason.includes('already been mined')
    || reason.includes('already used')
    || reason.includes('nonce too low')
    || reason.includes('nonce has already been used')
    || reason.includes('transaction underpriced')
    || reason.includes('replacement transaction underpriced')
  )
}

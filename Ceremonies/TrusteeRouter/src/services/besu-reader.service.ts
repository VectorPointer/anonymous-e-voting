import { ethers } from 'ethers'
import { VOTING_CONTRACT_ABI } from '../../../../Shared/crypto/voting-contract.js'
import { UpstreamUnavailableError } from '../domain/errors.js'

/**
 * Read-only view of the on-chain Voting contract.
 *
 * The TrusteeRouter does NOT sign transactions — it only reads the
 * aggregated ciphertexts and the registered voter count to seed the
 * tally ceremony. That's the whole Besu surface we need.
 */
const FR_BYTES = 32

export interface AggregatedCiphertexts {
  /** Flat layout: candidateCount * 4 * 32 bytes (ΣR.x, ΣR.y, ΣC.x, ΣC.y). */
  readonly sumsFlat: Uint8Array
  /** Number of validated votes cast on-chain. */
  readonly voteCount: number
}

export interface ChainReadConfig {
  readonly chainRef: string
  readonly chainId: number
  readonly rpcUrl: string
}

export class BesuReader {
  private readonly provider: ethers.JsonRpcProvider

  constructor(private readonly chain: ChainReadConfig) {
    this.provider = new ethers.JsonRpcProvider(chain.rpcUrl)
  }

  destroy(): void {
    this.provider.destroy()
  }

  async ping(timeoutMs = 2_000): Promise<boolean> {
    try {
      await Promise.race([
        this.provider.getBlockNumber(),
        new Promise<never>((_, reject) => {
          setTimeout(() => reject(new Error('ping timeout')), timeoutMs)
        }),
      ])
      return true
    } catch {
      return false
    }
  }

  async verifyChainId(): Promise<void> {
    try {
      const network = await this.provider.getNetwork()
      const actual = Number(network.chainId)
      if (actual !== this.chain.chainId) {
        throw new UpstreamUnavailableError(
          `RPC chainId mismatch for '${this.chain.chainRef}': expected ${this.chain.chainId}, got ${actual}`,
        )
      }
    } catch (error) {
      if (error instanceof UpstreamUnavailableError) throw error
      throw new UpstreamUnavailableError(
        `Besu RPC chain identity check failed for '${this.chain.chainRef}': ${error instanceof Error ? error.message : String(error)}`,
      )
    }
  }

  async readAggregatedCiphertexts(
    contractAddress: string,
    candidateCount: number,
  ): Promise<AggregatedCiphertexts> {
    if (candidateCount < 1) {
      throw new Error('candidateCount must be a positive integer')
    }
    await this.verifyChainId()
    const contract = new ethers.Contract(
      ethers.getAddress(contractAddress),
      VOTING_CONTRACT_ABI,
      this.provider,
    )

    const voteCountRaw = await this.callOrWrap<bigint>(() => contract.voteCount())
    const sumsFlat = new Uint8Array(candidateCount * 4 * FR_BYTES)

    for (let candidateIndex = 0; candidateIndex < candidateCount; candidateIndex += 1) {
      const words = await this.callOrWrap<[bigint, bigint, bigint, bigint]>(() => (
        contract.getCiphertext(candidateIndex)
      ))
      const offset = candidateIndex * 4 * FR_BYTES
      writeUint256Le(sumsFlat, offset, words[0])
      writeUint256Le(sumsFlat, offset + FR_BYTES, words[1])
      writeUint256Le(sumsFlat, offset + FR_BYTES * 2, words[2])
      writeUint256Le(sumsFlat, offset + FR_BYTES * 3, words[3])
    }

    return { sumsFlat, voteCount: Number(voteCountRaw) }
  }

  private async callOrWrap<T>(fn: () => Promise<T> | T): Promise<T> {
    try {
      return await fn()
    } catch (error) {
      throw new UpstreamUnavailableError(
        `Besu RPC call failed for '${this.chain.chainRef}': ${error instanceof Error ? error.message : String(error)}`,
      )
    }
  }
}

function writeUint256Le(buffer: Uint8Array, offset: number, value: bigint): void {
  let remaining = value
  for (let byte = 0; byte < FR_BYTES; byte += 1) {
    buffer[offset + byte] = Number(remaining & 0xffn)
    remaining >>= 8n
  }
}

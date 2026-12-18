import { ethers } from 'ethers'
import { env } from '../config/env.js'
import { BadRequestError } from '../lib/errors.js'
import { sha256Hex, stableStringify } from '../../../Shared/crypto/canonical-json.js'
import {
  describeVotingContractPhase,
  VOTING_CONTRACT_ABI,
} from '../../../Shared/crypto/voting-contract.js'
import { electionsService } from './elections.service.js'
import type { AuditChainLog, AuditChainLogVoteEvent } from '../types/index.js'

function toHex256(value: bigint): string {
  return `0x${value.toString(16).padStart(64, '0')}`
}

function toIsoStringFromUnixSeconds(value: bigint): string {
  return new Date(Number(value) * 1000).toISOString()
}

export type OnChainVoteStatus = 'pending' | 'confirmed' | 'not_found'

export interface OnChainVoteStatusResult {
  status: OnChainVoteStatus
  blockNumber: number | null
  blockHash: string | null
  blockTimestamp: number | null
  txHash: string | null
  nullifierHex: string
}

class ChainLogService {
  async getVoteStatusByNullifier(
    portalElectionId: string,
    nullifierHex: string,
  ): Promise<OnChainVoteStatusResult> {
    const election = await electionsService.getById(portalElectionId)
    const artifacts = election.artifactsConfig
    const onChainState = election.onChainState
    const electionContractAddress = onChainState?.electionContract ?? null

    if (!electionContractAddress || electionContractAddress === 'unconfigured') {
      return {
        status: 'pending',
        blockNumber: null,
        blockHash: null,
        blockTimestamp: null,
        txHash: null,
        nullifierHex,
      }
    }

    const rpcUrl = artifacts?.rpcUrl ?? env.BESU_RPC_URL
    const provider = new ethers.JsonRpcProvider(rpcUrl)
    const contract = new ethers.Contract(electionContractAddress, VOTING_CONTRACT_ABI, provider)

    const nullifierBigint = BigInt(nullifierHex)
    const fromBlock = onChainState?.deployment.blockNumber ?? 0
    const latestBlock = await provider.getBlockNumber()

    const logs = await contract.queryFilter(
      contract.filters.VoteCast(nullifierBigint),
      fromBlock,
      latestBlock,
    )

    if (logs.length === 0) {
      return {
        status: 'not_found',
        blockNumber: null,
        blockHash: null,
        blockTimestamp: null,
        txHash: null,
        nullifierHex,
      }
    }

    const log = logs[0]
    const block = await provider.getBlock(log.blockNumber)

    return {
      status: 'confirmed',
      blockNumber: log.blockNumber,
      blockHash: log.blockHash ?? block?.hash ?? null,
      blockTimestamp: block ? Number(block.timestamp) : null,
      txHash: log.transactionHash,
      nullifierHex,
    }
  }

  async getChainLog(portalElectionId: string): Promise<AuditChainLog> {
    const election = await electionsService.getById(portalElectionId)
    const artifacts = election.artifactsConfig
    const onChainState = election.onChainState
    const electionContractAddress = onChainState?.electionContract ?? null

    if (!electionContractAddress || electionContractAddress === 'unconfigured') {
      throw new BadRequestError(
        'Election contract address is not yet registered. Run the deployment step before auditing the chain log.',
      )
    }

    const rpcUrl = artifacts?.rpcUrl ?? env.BESU_RPC_URL
    const provider = new ethers.JsonRpcProvider(rpcUrl)
    const contract = new ethers.Contract(electionContractAddress, VOTING_CONTRACT_ABI, provider)

    const [
      network,
      onChainVoteCount,
      onChainFinalized,
      onChainPartialCount,
      onChainVerifier,
      onChainProtocolElectionId,
      onChainMerkleRoot,
      onChainSnapshotHash,
      onChainK,
      onChainVotingStartsAt,
      onChainVotingEndsAt,
      onChainPhase,
      onChainThreshold,
      onChainNumAuth,
      tallyPkRaw,
      owner,
    ] = await Promise.all([
      provider.getNetwork(),
      contract.voteCount() as Promise<bigint>,
      contract.finalized() as Promise<boolean>,
      contract.partialCount() as Promise<bigint>,
      contract.verifier() as Promise<string>,
      contract.protocolElectionId() as Promise<bigint>,
      contract.merkleRoot() as Promise<bigint>,
      contract.snapshotHash() as Promise<string>,
      contract.k() as Promise<bigint>,
      contract.votingStartsAt() as Promise<bigint>,
      contract.votingEndsAt() as Promise<bigint>,
      contract.currentPhase() as Promise<bigint>,
      contract.threshold() as Promise<bigint>,
      contract.numAuth() as Promise<bigint>,
      contract.tallyPk() as Promise<{ x: bigint; y: bigint } | [bigint, bigint]>,
      contract.owner() as Promise<string>,
    ])

    const numAuthNumber = Number(onChainNumAuth)
    const authorities: string[] = await Promise.all(
      Array.from({ length: numAuthNumber }, (_, index) => contract.authorities(index) as Promise<string>),
    )

    const tallyPk = Array.isArray(tallyPkRaw)
      ? { x: tallyPkRaw[0], y: tallyPkRaw[1] }
      : tallyPkRaw

    const deployment = onChainState?.deployment ?? null
    const fromBlock = deployment?.blockNumber ?? 0
    const latestBlock = await provider.getBlockNumber()

    const [voteLogs, partialLogs, tallyLogs] = await Promise.all([
      contract.queryFilter(contract.filters.VoteCast(), fromBlock, latestBlock),
      contract.queryFilter(contract.filters.PartialDecryptionSubmitted(), fromBlock, latestBlock),
      contract.queryFilter(contract.filters.TallyFinalized(), fromBlock, latestBlock),
    ])

    const blockNumbers = new Set<number>()
    for (const log of [...voteLogs, ...partialLogs, ...tallyLogs]) blockNumbers.add(log.blockNumber)
    const blockMap = new Map<number, { timestamp: number; hash: string }>()
    await Promise.all(
      Array.from(blockNumbers).map(async (n) => {
        const block = await provider.getBlock(n)
        if (block) blockMap.set(n, { timestamp: Number(block.timestamp), hash: block.hash ?? '' })
      }),
    )

    const txCache = new Map<string, { from: string; to: string | null }>()
    const receiptCache = new Map<
      string,
      { gasUsed: bigint; effectiveGasPrice: bigint | null; status: number | null }
    >()

    async function enrichTx(txHash: string) {
      if (!txCache.has(txHash)) {
        const tx = await provider.getTransaction(txHash)
        if (tx) txCache.set(txHash, { from: tx.from, to: tx.to ?? null })
      }
      if (!receiptCache.has(txHash)) {
        const receipt = await provider.getTransactionReceipt(txHash)
        if (receipt) {
          receiptCache.set(txHash, {
            gasUsed: receipt.gasUsed,
            effectiveGasPrice: receipt.gasPrice ?? null,
            status: receipt.status ?? null,
          })
        }
      }
    }

    await Promise.all(
      Array.from(new Set([...voteLogs, ...partialLogs, ...tallyLogs].map((l) => l.transactionHash))).map(enrichTx),
    )

    const sortedVoteLogs = [...voteLogs].sort((a, b) => {
      if (a.blockNumber !== b.blockNumber) return a.blockNumber - b.blockNumber
      if (a.transactionIndex !== b.transactionIndex) return a.transactionIndex - b.transactionIndex
      return a.index - b.index
    })

    const seenNullifiers = new Set<string>()
    const voteEvents: AuditChainLogVoteEvent[] = sortedVoteLogs.map((log, order) => {
      const parsed = contract.interface.parseLog({ topics: [...log.topics], data: log.data })
      const nullifierBigint = parsed!.args[0] as bigint
      const protocolElectionIdBigint = parsed!.args[1] as bigint
      const nullifierHex = toHex256(nullifierBigint)
      const blockInfo = blockMap.get(log.blockNumber)
      const tx = txCache.get(log.transactionHash)
      const receipt = receiptCache.get(log.transactionHash)
      const isDuplicate = seenNullifiers.has(nullifierHex)
      seenNullifiers.add(nullifierHex)

      return {
        order,
        blockNumber: log.blockNumber,
        blockHash: blockInfo?.hash ?? (log.blockHash ?? ''),
        blockTimestamp: blockInfo?.timestamp ?? null,
        txHash: log.transactionHash,
        txIndex: log.transactionIndex,
        logIndex: log.index,
        nullifier: nullifierBigint.toString(),
        nullifierHex,
        protocolElectionId: protocolElectionIdBigint.toString(),
        cumulativeVoteCountAfter: order + 1,
        from: tx?.from ?? null,
        to: tx?.to ?? null,
        gasUsed: receipt?.gasUsed.toString() ?? null,
        effectiveGasPrice: receipt?.effectiveGasPrice?.toString() ?? null,
        txStatus: receipt?.status ?? null,
        isDuplicateNullifier: isDuplicate,
      }
    })

    const partialEvents = partialLogs
      .sort((a, b) => a.blockNumber - b.blockNumber || a.index - b.index)
      .map((log) => {
        const parsed = contract.interface.parseLog({ topics: [...log.topics], data: log.data })
        const blockInfo = blockMap.get(log.blockNumber)
        return {
          authorityIndex: Number(parsed!.args[0] as bigint),
          blockNumber: log.blockNumber,
          blockHash: blockInfo?.hash ?? (log.blockHash ?? ''),
          blockTimestamp: blockInfo?.timestamp ?? null,
          txHash: log.transactionHash,
          logIndex: log.index,
        }
      })

    const tallyFinalizedEvent = tallyLogs[0]
      ? (() => {
          const log = tallyLogs[0]
          const parsed = contract.interface.parseLog({ topics: [...log.topics], data: log.data })
          const blockInfo = blockMap.get(log.blockNumber)
          return {
            blockNumber: log.blockNumber,
            blockHash: blockInfo?.hash ?? (log.blockHash ?? ''),
            blockTimestamp: blockInfo?.timestamp ?? null,
            txHash: log.transactionHash,
            logIndex: log.index,
            contractTimestamp: Number(parsed!.args[0] as bigint),
          }
        })()
      : null

    const header = {
      portalElectionId,
      protocolElectionId: toHex256(onChainProtocolElectionId),
      chainId: network.chainId.toString(),
      generatedAt: new Date().toISOString(),
      finalized: onChainFinalized,
      contracts: {
        electionContract: electionContractAddress,
        verifierContract: onChainState?.verifierContract ?? onChainVerifier,
        deploymentBlock: deployment?.blockNumber ?? null,
        deploymentTxHash: deployment?.txHash ?? null,
        deployer: deployment?.deployer ?? null,
        deployerVerifierKind: deployment?.verifierKind ?? null,
        owner,
      },
      onChainConfig: {
        merkleRoot: toHex256(onChainMerkleRoot),
        snapshotHash: onChainSnapshotHash,
        candidateCount: Number(onChainK),
        tallyPublicKey: { x: toHex256(tallyPk.x), y: toHex256(tallyPk.y) },
        threshold: Number(onChainThreshold),
        numAuthorities: numAuthNumber,
        authorities,
        phase: describeVotingContractPhase(onChainPhase),
        votingWindow: {
          openTime: toIsoStringFromUnixSeconds(onChainVotingStartsAt),
          closeTime: toIsoStringFromUnixSeconds(onChainVotingEndsAt),
        },
      },
      counters: {
        voteCount: Number(onChainVoteCount),
        partialDecryptCount: Number(onChainPartialCount),
        emittedVoteEvents: voteEvents.length,
      },
    }

    const body = {
      header,
      voteTrail: voteEvents,
      partialDecryptions: partialEvents,
      tallyFinalized: tallyFinalizedEvent,
    }

    const canonicalSha256 = sha256Hex(stableStringify(body))

    return { ...body, integrity: { canonicalSha256 } }
  }
}

export const chainLogService = new ChainLogService()

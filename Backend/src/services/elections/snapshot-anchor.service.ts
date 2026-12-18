import { ethers } from 'ethers'
import { normalizeHex } from '../../../../Shared/crypto/hex.js'
import { VOTING_CONTRACT_ABI } from '../../../../Shared/crypto/voting-contract.js'
import type { CensusSnapshotAnchor } from '../../types/index.js'

interface VerifyCensusSnapshotAnchorInput {
  rpcUrl: string
  electionContract: string
  verifierContract: string
  chainId: string
  blockNumber: number
  blockHash: string
  txHash: string
  expectedProtocolElectionId: string
  expectedMerkleRoot: string
  expectedSnapshotHash: string
}

function toHex256(value: bigint): string {
  return `0x${value.toString(16).padStart(64, '0')}`
}

function parseChainId(value: string): bigint {
  try {
    return BigInt(value)
  } catch {
    throw new Error(`chainId must be a decimal integer string (got: ${value})`)
  }
}

function normalizeAddress(value: string, label: string): string {
  try {
    return ethers.getAddress(value)
  } catch (error) {
    throw new Error(`${label} must be a valid Ethereum address: ${error instanceof Error ? error.message : String(error)}`)
  }
}

function assertHexEqual(actual: string, expected: string, label: string): void {
  const normalizedActual = normalizeHex(actual, `on-chain ${label}`)
  const normalizedExpected = normalizeHex(expected, `expected ${label}`)
  if (normalizedActual !== normalizedExpected) {
    throw new Error(
      `On-chain ${label} (${normalizedActual}) does not match the frozen census ${label} (${normalizedExpected}).`,
    )
  }
}

export async function verifyCensusSnapshotAnchor(
  input: VerifyCensusSnapshotAnchorInput,
): Promise<CensusSnapshotAnchor> {
  const electionContract = normalizeAddress(input.electionContract, 'electionContract')
  const verifierContract = normalizeAddress(input.verifierContract, 'verifierContract')
  const expectedChainId = parseChainId(input.chainId)
  const expectedMerkleRoot = normalizeHex(input.expectedMerkleRoot, 'expected merkleRoot')
  const expectedSnapshotHash = normalizeHex(input.expectedSnapshotHash, 'expected snapshotHash')
  const expectedProtocolElectionId = normalizeHex(input.expectedProtocolElectionId, 'expected electionId')
  const expectedBlockHash = normalizeHex(input.blockHash, 'deployment blockHash')
  const expectedTxHash = normalizeHex(input.txHash, 'deployment txHash')

  const provider = new ethers.JsonRpcProvider(input.rpcUrl)
  try {
    const network = await provider.getNetwork()
    if (network.chainId !== expectedChainId) {
      throw new Error(`RPC chainId (${network.chainId.toString()}) does not match imported chainId (${expectedChainId.toString()}).`)
    }

    const [electionCode, verifierCode, receipt] = await Promise.all([
      provider.getCode(electionContract),
      provider.getCode(verifierContract),
      provider.getTransactionReceipt(expectedTxHash),
    ])

    if (electionCode === '0x') {
      throw new Error(`No bytecode is deployed at electionContract ${electionContract}.`)
    }
    if (verifierCode === '0x') {
      throw new Error(`No bytecode is deployed at verifierContract ${verifierContract}.`)
    }
    if (!receipt) {
      throw new Error(`Deployment transaction ${expectedTxHash} was not found on the configured RPC.`)
    }
    if (receipt.status !== 1) {
      throw new Error(`Deployment transaction ${expectedTxHash} was reverted (status=0). No contract was deployed.`)
    }
    if (receipt.blockNumber !== input.blockNumber) {
      throw new Error(`Deployment blockNumber mismatch: imported ${input.blockNumber}, RPC returned ${receipt.blockNumber}.`)
    }
    if (normalizeHex(receipt.blockHash, 'receipt blockHash') !== expectedBlockHash) {
      throw new Error(`Deployment blockHash mismatch: imported ${expectedBlockHash}, RPC returned ${receipt.blockHash}.`)
    }
    if (receipt.contractAddress && normalizeAddress(receipt.contractAddress, 'receipt contractAddress') !== electionContract) {
      throw new Error(`Deployment receipt contractAddress (${receipt.contractAddress}) does not match electionContract (${electionContract}).`)
    }

    const contract = new ethers.Contract(electionContract, VOTING_CONTRACT_ABI, provider)
    const [onChainMerkleRoot, onChainSnapshotHash, onChainProtocolElectionId, onChainVerifier] = await Promise.all([
      contract.merkleRoot() as Promise<bigint>,
      contract.snapshotHash() as Promise<string>,
      contract.protocolElectionId() as Promise<bigint>,
      contract.verifier() as Promise<string>,
    ])

    assertHexEqual(toHex256(onChainMerkleRoot), expectedMerkleRoot, 'merkleRoot')
    assertHexEqual(onChainSnapshotHash, expectedSnapshotHash, 'snapshotHash')
    assertHexEqual(toHex256(onChainProtocolElectionId), expectedProtocolElectionId, 'protocolElectionId')
    if (normalizeAddress(onChainVerifier, 'on-chain verifier') !== verifierContract) {
      throw new Error(`VotingContract verifier (${onChainVerifier}) does not match imported verifierContract (${verifierContract}).`)
    }

    return {
      electionContract,
      verifierContract,
      chainId: expectedChainId.toString(),
      merkleRoot: expectedMerkleRoot,
      snapshotHash: expectedSnapshotHash,
      blockNumber: input.blockNumber,
      blockHash: expectedBlockHash,
      txHash: expectedTxHash,
      verifiedAt: new Date().toISOString(),
    }
  } finally {
    provider.destroy()
  }
}

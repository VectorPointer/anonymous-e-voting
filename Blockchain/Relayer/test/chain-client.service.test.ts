import assert from 'node:assert/strict'
import test from 'node:test'
import { ethers } from 'ethers'
import { BlockchainRejectedError, BlockchainUnavailableError } from '../src/domain/errors.js'
import { ChainClient } from '../src/services/chain-client.service.js'
import type { VoteContractCallExport } from '../src/types/votePacket.js'

const CONTRACT_CALL: VoteContractCallExport = {
  publicInputs: ['0x01', '0x02', '0x03'],
  proof: {
    A: ['0x04', '0x05'],
    B: [['0x06', '0x07'], ['0x08', '0x09']],
    C: ['0x0a', '0x0b'],
  },
}

const ELECTION_ADDRESS = '0x1111111111111111111111111111111111111111'
const SIGNER_ADDRESS = '0x2222222222222222222222222222222222222222'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyRecord = Record<string, any>

function createClient(overrides: {
  provider?: Partial<ethers.JsonRpcProvider>
  signer?: Partial<ethers.Wallet> & { address?: string }
  getContract?: (address: string) => {
    getAddress(): Promise<string>
    interface: { encodeFunctionData(name: string, args: unknown[]): string }
    voteCount?: () => Promise<bigint>
  }
} = {}): ChainClient {
  const client = Object.create(ChainClient.prototype) as AnyRecord

  client.provider = overrides.provider ?? {}
  client.signer = {
    address: SIGNER_ADDRESS,
    ...(overrides.signer ?? {}),
  }
  client.chainRef = 'test-chain'
  client.chainId = 1337
  client.contracts = new Map()
  client.getContract = overrides.getContract ?? ((address: string) => {
    assert.equal(address, ELECTION_ADDRESS)
    return {
      getAddress: async () => ELECTION_ADDRESS,
      interface: {
        encodeFunctionData: (name: string, args: unknown[]) => {
          assert.equal(name, 'castVote')
          assert.equal(Array.isArray(args), true)
          return '0x1234'
        },
      },
    }
  })

  return client as ChainClient
}

test('preflights a vote with eth_call before nonce allocation', async () => {
  let callRequest: ethers.TransactionRequest | null = null
  const client = createClient({
    provider: {
      call: async (request) => {
        callRequest = request
        return '0x'
      },
    },
  })

  await client.preflightVote(ELECTION_ADDRESS, CONTRACT_CALL)

  assert.deepEqual(callRequest, {
    from: SIGNER_ADDRESS,
    to: ELECTION_ADDRESS,
    data: '0x1234',
  })
})

test('maps preflight transport failures to blockchain unavailable', async () => {
  const client = createClient({
    provider: {
      call: async () => {
        throw new Error('socket hang up')
      },
    },
  })

  await assert.rejects(
    () => client.preflightVote(ELECTION_ADDRESS, CONTRACT_CALL),
    (error: unknown) => {
      assert.ok(error instanceof BlockchainUnavailableError)
      assert.match(error.publicMessage, /Blockchain RPC unavailable/)
      return true
    },
  )
})

test('maps preflight contract reverts to blockchain rejected', async () => {
  const client = createClient({
    provider: {
      call: async () => {
        const error = new Error('execution reverted: duplicate nullifier') as Error & {
          info?: { error?: { message?: string } }
        }
        error.info = { error: { message: 'execution reverted: duplicate nullifier' } }
        throw error
      },
    },
  })

  await assert.rejects(
    () => client.preflightVote(ELECTION_ADDRESS, CONTRACT_CALL),
    (error: unknown) => {
      assert.ok(error instanceof BlockchainRejectedError)
      assert.match(error.publicMessage, /duplicate nullifier/)
      return true
    },
  )
})

test('signs a transaction with the nonce supplied by the outbox store', async () => {
  const rawTransaction = '0x1234'
  let populatedNonce: number | null = null
  const client = createClient({
    signer: {
      populateTransaction: async (request) => {
        populatedNonce = Number(request.nonce)
        return request as ethers.TransactionLike<string>
      },
      signTransaction: async () => rawTransaction,
    },
  })

  const result = await client.signVoteWithNonce(ELECTION_ADDRESS, CONTRACT_CALL, 7)
  assert.deepEqual(result, {
    txHash: ethers.keccak256(rawTransaction),
    rawTransaction,
    nonce: 7,
  })
  assert.equal(populatedNonce, 7)
})

test('maps signing transport failures to blockchain unavailable', async () => {
  const client = createClient({
    signer: {
      populateTransaction: async () => {
        throw new Error('missing response from RPC endpoint')
      },
    },
  })

  await assert.rejects(
    () => client.signVoteWithNonce(ELECTION_ADDRESS, CONTRACT_CALL, 7),
    (error: unknown) => {
      assert.ok(error instanceof BlockchainUnavailableError)
      assert.match(error.publicMessage, /Blockchain RPC unavailable/)
      return true
    },
  )
})

test('surfaces contract-side signing errors as blockchain rejected', async () => {
  const client = createClient({
    provider: {
      call: async () => {
        const error = new Error('execution reverted: duplicate nullifier') as Error & {
          info?: { error?: { message?: string } }
        }
        error.info = { error: { message: 'execution reverted: duplicate nullifier' } }
        throw error
      },
    },
    signer: {
      populateTransaction: async () => {
        throw new Error('missing revert data')
      },
    },
  })

  await assert.rejects(
    () => client.signVoteWithNonce(ELECTION_ADDRESS, CONTRACT_CALL, 7),
    (error: unknown) => {
      assert.ok(error instanceof BlockchainRejectedError)
      assert.match(error.publicMessage, /duplicate nullifier/)
      return true
    },
  )
})

test('maps broadcast transport failures to blockchain unavailable', async () => {
  const client = createClient({
    provider: {
      broadcastTransaction: async () => {
        throw new Error('socket hang up')
      },
    },
  })

  await assert.rejects(
    () => client.broadcastSignedVote('0x1234', '0xdeadbeef'),
    (error: unknown) => {
      assert.ok(error instanceof BlockchainUnavailableError)
      assert.match(error.publicMessage, /Blockchain RPC unavailable/)
      return true
    },
  )
})

test('treats already-known signed transactions as broadcast success', async () => {
  const client = createClient({
    provider: {
      broadcastTransaction: async () => {
        throw new Error('already known')
      },
    },
  })

  const result = await client.broadcastSignedVote('0x1234', '0xdeadbeef')
  assert.deepEqual(result, { txHash: '0xdeadbeef' })
})

test('treats nonce-too-low rebroadcasts as idempotent broadcast success', async () => {
  const client = createClient({
    provider: {
      broadcastTransaction: async () => {
        throw new Error('nonce too low')
      },
    },
  })

  const result = await client.broadcastSignedVote('0x1234', '0xdeadbeef')
  assert.deepEqual(result, { txHash: '0xdeadbeef' })
})

test('verifies the RPC chainId against the registry chainId', async () => {
  const client = createClient({
    provider: {
      send: async (method) => {
        assert.equal(method, 'eth_chainId')
        return '0x539'
      },
    },
  })

  await client.verifyChainId()
})

test('rejects an RPC chainId mismatch', async () => {
  const client = createClient({
    provider: {
      send: async () => '0x1',
    },
  })

  await assert.rejects(
    () => client.verifyChainId(),
    (error: unknown) => {
      assert.ok(error instanceof BlockchainUnavailableError)
      assert.match(error.publicMessage, /chainId mismatch/)
      return true
    },
  )
})

test('reads transaction confirmation without starting a per-transaction watcher', async () => {
  const client = createClient({
    provider: {
      getTransactionReceipt: async () => ({ status: 1, blockNumber: 42 } as ethers.TransactionReceipt),
    },
  })

  const result = await client.getTransactionConfirmation('0xdeadbeef')
  assert.deepEqual(result, { status: 'confirmed', blockNumber: 42, error: null })
})

test('returns pending confirmation status when no receipt exists yet', async () => {
  const client = createClient({
    provider: {
      getTransactionReceipt: async () => null,
    },
  })

  const result = await client.getTransactionConfirmation('0xdeadbeef')
  assert.deepEqual(result, { status: 'pending', blockNumber: null, error: null })
})

test('returns reverted status when the receipt failed on-chain', async () => {
  const client = createClient({
    provider: {
      getTransactionReceipt: async () => ({ status: 0, blockNumber: 42 } as ethers.TransactionReceipt),
    },
  })

  const result = await client.getTransactionConfirmation('0xdeadbeef')
  assert.deepEqual(result, {
    status: 'reverted',
    blockNumber: 42,
    error: 'Transaction reverted: 0xdeadbeef',
  })
})

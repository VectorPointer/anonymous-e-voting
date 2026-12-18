import { ethers } from 'ethers'
import {
  describeVotingContractPhase,
  VOTING_CONTRACT_ABI,
  VOTING_VERIFIER_ABI,
} from '../../../Shared/crypto/voting-contract.js'

const votingInterface = new ethers.Interface(VOTING_CONTRACT_ABI)
const verifierInterface = new ethers.Interface(VOTING_VERIFIER_ABI)
const providerCache = new Map<string, ethers.JsonRpcProvider>()

function resolveRpcUrl(ref: string): string {
  if (typeof window !== 'undefined') {
    if (/^https?:\/\//i.test(ref)) {
      const url = new URL(ref)
      if (shouldProxyRpcThroughApp(url, window.location)) {
        return new URL('/rpc', window.location.origin).toString()
      }

      return url.toString()
    }

    return new URL(ref, window.location.origin).toString()
  }

  if (/^https?:\/\//i.test(ref)) {
    return ref
  }

  return ref
}

function shouldProxyRpcThroughApp(url: URL, location: Location): boolean {
  if (location.protocol === 'https:' && url.protocol !== 'https:') {
    return true
  }

  return isPrivateRpcHost(url.hostname)
}

function isPrivateRpcHost(hostname: string): boolean {
  if (
    hostname === 'localhost'
    || hostname === '0.0.0.0'
    || hostname === '::1'
    || hostname === '[::1]'
    || hostname.endsWith('.local')
    || hostname.endsWith('.internal')
    || hostname.endsWith('.svc.cluster.local')
    || /^127\./.test(hostname)
    || /^10\./.test(hostname)
    || /^192\.168\./.test(hostname)
  ) {
    return true
  }

  const privateRange172 = hostname.match(/^172\.(\d{1,3})\./)
  if (!privateRange172) {
    return false
  }

  const secondOctet = Number.parseInt(privateRange172[1] ?? '', 10)
  return secondOctet >= 16 && secondOctet <= 31
}

interface RawBlock {
  readonly number: string
  readonly hash: string
  readonly timestamp: string
  readonly miner: string
  readonly gasUsed: string
  readonly gasLimit: string
  readonly transactions: readonly RawTransaction[]
}

interface RawTransaction {
  readonly hash: string
  readonly from: string
  readonly to: string | null
  readonly value: string
  readonly gas: string
  readonly gasPrice?: string
  readonly nonce: string
  readonly transactionIndex: string
  readonly input: string
}

interface RawReceipt {
  readonly contractAddress: string | null
  readonly blockNumber?: string
  readonly status?: string
}

interface RawLog {
  readonly address: string
  readonly blockNumber: string
  readonly transactionHash: string
  readonly logIndex: string
  readonly topics: readonly string[]
  readonly data: string
}

interface ContractLookupEntry {
  readonly label: string
  readonly iface: ethers.Interface
}

export interface DashboardConfig {
  readonly rpcPath: string | null
  readonly electionAddress: string | null
  readonly verifierAddress: string | null
  readonly blockLimit: number
  readonly chainId?: number | null
}

export interface DashboardSnapshot {
  readonly generatedAt: number
  readonly rpcPath: string | null
  readonly node: NodeSummary
  readonly txpool: TxpoolSummary
  readonly blocks: readonly BlockSummary[]
  readonly activityBlocks: readonly BlockSummary[]
  readonly recentTransactions: readonly TransactionSummary[]
  readonly contract: ContractSummary
  readonly verifier: VerifierSummary
  readonly events: readonly EventSummary[]
}

export interface NodeSummary {
  readonly clientVersion: string
  readonly chainId: number
  readonly peerCount: number
  readonly syncing: unknown
  readonly latestBlock: number
  readonly latestBlockHash: string
  readonly latestTimestamp: number
  readonly gasPriceWei: string
}

export interface TxpoolSummary {
  readonly localCount: number
  readonly remoteCount: number
  readonly transactions: readonly PendingTransactionSummary[]
}

export interface PendingTransactionSummary {
  readonly hash: string
  readonly from: string | null
  readonly to: string | null
  readonly nonce: number
  readonly addedToPoolAt: string | null
}

export interface BlockSummary {
  readonly number: number
  readonly hash: string
  readonly timestamp: number
  readonly miner: string | null
  readonly gasUsed: number
  readonly gasLimit: number
  readonly transactionCount: number
  readonly transactions: readonly TransactionSummary[]
}

export interface TransactionSummary {
  readonly hash: string
  readonly from: string | null
  readonly to: string | null
  readonly valueWei: string
  readonly gas: number
  readonly gasPriceWei: string
  readonly status: number
  readonly nonce: number
  readonly transactionIndex: number
  readonly contractLabel: string | null
  readonly functionName: string
  readonly blockNumber: number
  readonly timestamp: number
}

export interface CiphertextEntry {
  readonly candidateIndex: number
  readonly Rx: string
  readonly Ry: string
  readonly Cx: string
  readonly Cy: string
}

export interface ContractSummary {
  readonly available: boolean
  readonly address: string | null
  readonly owner: string | null
  readonly verifier: string | null
  readonly protocolElectionId: string | null
  readonly merkleRoot: string | null
  readonly snapshotHash: string | null
  readonly candidateCount: number | null
  readonly votingStartsAt: string | null
  readonly votingEndsAt: string | null
  readonly phase: string | null
  readonly expectedPublicInputCount: number | null
  readonly threshold: number | null
  readonly authorityCount: number | null
  readonly partialCount: number | null
  readonly voteCount: number | null
  readonly finalized: boolean | null
  readonly messagePointCount: number | null
  readonly ciphertexts: readonly CiphertextEntry[]
  readonly tallyStatus: string
  readonly error: string | null
}

export interface VerifierSummary {
  readonly available: boolean
  readonly address: string | null
  readonly owner: string | null
  readonly nPub: number | null
  readonly candidateCount: number | null
  readonly error: string | null
}

export interface EventSummary {
  readonly name: string
  readonly contractLabel: string
  readonly address: string
  readonly blockNumber: number
  readonly timestamp: number | null
  readonly logIndex: number
  readonly transactionHash: string
  readonly summary: string
  readonly details: Record<string, string | string[] | boolean>
}

export function defaultDashboardConfig(): DashboardConfig {
  return {
    rpcPath: '/rpc',
    electionAddress: optionalEnv(import.meta.env.VITE_ELECTION_ADDRESS),
    verifierAddress: optionalEnv(import.meta.env.VITE_VERIFIER_ADDRESS),
    blockLimit: parsePositiveInteger(import.meta.env.VITE_BLOCK_LIMIT, 12),
  }
}

export function refreshIntervalMs(): number {
  return parsePositiveInteger(import.meta.env.VITE_REFRESH_INTERVAL_MS, 2500)
}

export interface AuditInfrastructureStatus {
  readonly available: boolean
  readonly reason: string | null
}

export async function inspectAuditInfrastructure(config: Pick<DashboardConfig, 'rpcPath' | 'electionAddress' | 'chainId'>): Promise<AuditInfrastructureStatus> {
  if (!config.rpcPath) {
    return { available: false, reason: 'The public RPC URL is not configured.' }
  }

  const normalizedAddress = normalizeAddress(config.electionAddress)
  if (!normalizedAddress) {
    return { available: false, reason: 'The election contract is not configured.' }
  }

  try {
    const provider = getProvider(config.rpcPath, config.chainId ?? null)
    const [latestBlock, chainIdHex] = await Promise.all([
      provider.send('eth_getBlockByNumber', ['latest', false]) as Promise<{ hash?: string } | null>,
      provider.send('eth_chainId', []) as Promise<string>,
    ])

    if (!latestBlock?.hash) {
      return { available: false, reason: 'The RPC did not return the latest block.' }
    }

    const resolvedChainId = parseHexNumber(chainIdHex)
    if (config.chainId !== null && config.chainId !== undefined && resolvedChainId !== config.chainId) {
      return {
        available: false,
        reason: `The RPC chainId (${resolvedChainId}) does not match the election chainId (${config.chainId}).`,
      }
    }

    if (!await deployedCodeExists(provider, normalizedAddress)) {
      return { available: false, reason: 'The election contract is not deployed on the configured RPC.' }
    }

    return { available: true, reason: null }
  } catch (error) {
    return { available: false, reason: asErrorMessage(error) }
  }
}

export async function loadDashboardSnapshot(config: DashboardConfig): Promise<DashboardSnapshot> {
  if (!config.rpcPath) {
    throw new Error('The public RPC URL is not configured.')
  }

  const provider = getProvider(config.rpcPath, config.chainId ?? null)
  const latestBlock = await provider.send('eth_getBlockByNumber', ['latest', true]) as RawBlock | null
  if (!latestBlock) {
    throw new Error('The RPC did not return the latest block.')
  }

  const latestBlockNumber = parseHexNumber(latestBlock.number)
  const fromBlock = Math.max(0, latestBlockNumber - config.blockLimit + 1)

  const [clientVersion, chainIdHex, peerCountHex, syncing, gasPriceHex, txpoolStatistics, txpoolTransactions] = await Promise.all([
    provider.send('web3_clientVersion', []) as Promise<string>,
    provider.send('eth_chainId', []) as Promise<string>,
    provider.send('net_peerCount', []) as Promise<string>,
    provider.send('eth_syncing', []),
    provider.send('eth_gasPrice', []) as Promise<string>,
    safeProviderCall<Record<string, unknown>>(provider, 'txpool_besuStatistics', [], {}),
    safeProviderCall<readonly Record<string, unknown>[]>(provider, 'txpool_besuTransactions', [], []),
  ])

  const contract = await loadVotingContractState(provider, config.electionAddress)
  const resolvedVerifierAddress = config.verifierAddress ?? contract.verifier
  const verifier = await loadVerifierState(provider, resolvedVerifierAddress)

  const contractLookup = buildContractLookup(contract, verifier)

  const blocks = await loadRecentBlocks(provider, fromBlock, latestBlockNumber, contractLookup)
  const blockTimestampMap = new Map(blocks.map((block) => [block.number, block.timestamp]))
  const events = await loadEvents(provider, 0, latestBlockNumber, contract, blockTimestampMap)
  const activityBlocks = await loadBlocksByNumbers(
    provider,
    Array.from(new Set(events.map((event) => event.blockNumber))),
    contractLookup,
  )

  return {
    generatedAt: Date.now(),
    rpcPath: config.rpcPath,
    node: {
      clientVersion,
      chainId: parseHexNumber(chainIdHex),
      peerCount: parseHexNumber(peerCountHex),
      syncing,
      latestBlock: latestBlockNumber,
      latestBlockHash: latestBlock.hash,
      latestTimestamp: parseHexNumber(latestBlock.timestamp),
      gasPriceWei: parseHexBigInt(gasPriceHex).toString(),
    },
    txpool: {
      localCount: parseLooseNumber(txpoolStatistics.localCount),
      remoteCount: parseLooseNumber(txpoolStatistics.remoteCount),
      transactions: txpoolTransactions.slice(0, 10).map((entry) => ({
        hash: typeof entry.hash === 'string' ? entry.hash : '-',
        from: normalizeAddress(entry.from),
        to: normalizeAddress(entry.to),
        nonce: parseLooseNumber(entry.nonce),
        addedToPoolAt: typeof entry.addedToPoolAt === 'string' ? entry.addedToPoolAt : null,
      })),
    },
    blocks,
    activityBlocks,
    recentTransactions: blocks
      .flatMap((block) => block.transactions)
      .sort((left, right) => compareTransactions(right, left)),
    contract,
    verifier,
    events,
  }
}

export async function lookupBlock(config: DashboardConfig, query: string): Promise<BlockSummary | null> {
  if (!config.rpcPath) {
    throw new Error('The public RPC URL is not configured.')
  }

  const normalizedQuery = query.trim()
  if (normalizedQuery.length === 0) {
    return null
  }

  const provider = getProvider(config.rpcPath, config.chainId ?? null)
  const rawBlock = await loadRawBlockByQuery(provider, normalizedQuery)
  if (!rawBlock) {
    return null
  }

  const contract = await loadVotingContractState(provider, config.electionAddress)
  const verifier = await loadVerifierState(provider, config.verifierAddress ?? contract.verifier)
  const blocks = await hydrateBlocks(provider, [rawBlock], buildContractLookup(contract, verifier))
  return blocks[0] ?? null
}

export async function lookupTransaction(config: DashboardConfig, query: string): Promise<TransactionSummary | null> {
  if (!config.rpcPath) {
    throw new Error('The public RPC URL is not configured.')
  }

  const hash = query.trim()
  if (!isHexHash(hash)) {
    return null
  }

  const provider = getProvider(config.rpcPath, config.chainId ?? null)
  const [transaction, receipt] = await Promise.all([
    provider.send('eth_getTransactionByHash', [hash]) as Promise<(RawTransaction & { readonly blockNumber?: string }) | null>,
    provider.send('eth_getTransactionReceipt', [hash]) as Promise<RawReceipt | null>,
  ])
  const blockNumberHex = receipt?.blockNumber ?? transaction?.blockNumber
  if (!blockNumberHex) {
    return null
  }
  const blockNumber = parseHexNumber(blockNumberHex)

  const block = await lookupBlock(config, String(blockNumber))
  return block?.transactions.find((entry) => entry.hash.toLowerCase() === hash.toLowerCase()) ?? null
}

function buildContractLookup(contract: ContractSummary, verifier: VerifierSummary): Map<string, ContractLookupEntry> {
  const contractLookup = new Map<string, ContractLookupEntry>()
  if (contract.available && contract.address) {
    contractLookup.set(contract.address.toLowerCase(), { label: 'VotingContract', iface: votingInterface })
  }
  if (verifier.available && verifier.address) {
    contractLookup.set(verifier.address.toLowerCase(), { label: 'Verifier', iface: verifierInterface })
  }
  return contractLookup
}

async function loadRawBlockByQuery(provider: ethers.JsonRpcProvider, query: string): Promise<RawBlock | null> {
  if (isHexHash(query)) {
    return provider.send('eth_getBlockByHash', [query, true]) as Promise<RawBlock | null>
  }

  const numericQuery = query.startsWith('#') ? query.slice(1) : query
  if (!/^\d+$/.test(numericQuery)) {
    return null
  }

  return provider.send('eth_getBlockByNumber', [ethers.toQuantity(Number.parseInt(numericQuery, 10)), true]) as Promise<RawBlock | null>
}

function isHexHash(value: string): boolean {
  return /^0x[0-9a-fA-F]{64}$/.test(value)
}

async function loadRecentBlocks(
  provider: ethers.JsonRpcProvider,
  fromBlock: number,
  toBlock: number,
  contractLookup: ReadonlyMap<string, ContractLookupEntry>,
): Promise<readonly BlockSummary[]> {
  const blockNumbers = Array.from({ length: toBlock - fromBlock + 1 }, (_, index) => fromBlock + index)
  const rawBlocks = await Promise.all(
    blockNumbers.map((blockNumber) => provider.send('eth_getBlockByNumber', [ethers.toQuantity(blockNumber), true]) as Promise<RawBlock | null>),
  )

  return hydrateBlocks(provider, rawBlocks.filter((block): block is RawBlock => block !== null), contractLookup)
}

async function loadBlocksByNumbers(
  provider: ethers.JsonRpcProvider,
  blockNumbers: readonly number[],
  contractLookup: ReadonlyMap<string, ContractLookupEntry>,
): Promise<readonly BlockSummary[]> {
  if (blockNumbers.length === 0) {
    return []
  }

  const rawBlocks = await Promise.all(
    blockNumbers.map((blockNumber) => provider.send('eth_getBlockByNumber', [ethers.toQuantity(blockNumber), true]) as Promise<RawBlock | null>),
  )
  return hydrateBlocks(provider, rawBlocks.filter((block): block is RawBlock => block !== null), contractLookup)
}

async function hydrateBlocks(
  provider: ethers.JsonRpcProvider,
  rawBlocks: readonly RawBlock[],
  contractLookup: ReadonlyMap<string, ContractLookupEntry>,
): Promise<readonly BlockSummary[]> {
  const blocks = await Promise.all(
    rawBlocks.map(async (block) => {
      const transactionEntries = await Promise.all(
        block.transactions.map(async (transaction) => {
          const receipt = await provider.send('eth_getTransactionReceipt', [transaction.hash]) as RawReceipt | null
          const decoded = decodeTransaction(transaction, receipt, contractLookup)
          return {
            hash: transaction.hash,
            from: normalizeAddress(transaction.from),
            to: normalizeAddress(transaction.to),
            valueWei: parseHexBigInt(transaction.value).toString(),
            gas: parseHexNumber(transaction.gas),
            gasPriceWei: parseHexBigInt(transaction.gasPrice ?? '0x0').toString(),
            status: parseHexNumber(receipt?.status ?? '0x0'),
            nonce: parseHexNumber(transaction.nonce),
            transactionIndex: parseHexNumber(transaction.transactionIndex),
            contractLabel: decoded.contractLabel,
            functionName: decoded.functionName,
            blockNumber: parseHexNumber(block.number),
            timestamp: parseHexNumber(block.timestamp),
          } satisfies TransactionSummary
        }),
      )

      return {
        number: parseHexNumber(block.number),
        hash: block.hash,
        timestamp: parseHexNumber(block.timestamp),
        miner: normalizeAddress(block.miner),
        gasUsed: parseHexNumber(block.gasUsed),
        gasLimit: parseHexNumber(block.gasLimit),
        transactionCount: transactionEntries.length,
        transactions: transactionEntries.sort((left, right) => compareTransactions(left, right)),
      } satisfies BlockSummary
    }),
  )

  return blocks.sort((left, right) => left.number - right.number)
}

function compareTransactions(left: TransactionSummary, right: TransactionSummary): number {
  if (left.blockNumber !== right.blockNumber) {
    return left.blockNumber - right.blockNumber
  }
  return left.transactionIndex - right.transactionIndex
}

function decodeTransaction(
  transaction: RawTransaction,
  receipt: RawReceipt | null,
  contractLookup: ReadonlyMap<string, ContractLookupEntry>,
): { contractLabel: string | null; functionName: string } {
  if (transaction.to === null) {
    const deployedAddress = normalizeAddress(receipt?.contractAddress)
    if (deployedAddress) {
      const deployed = contractLookup.get(deployedAddress.toLowerCase())
      if (deployed) {
        return { contractLabel: deployed.label, functionName: `deploy ${deployed.label}` }
      }
    }
    return { contractLabel: null, functionName: 'contract deployment' }
  }

  const destination = normalizeAddress(transaction.to)
  if (!destination) {
    return { contractLabel: null, functionName: 'contract call' }
  }

  const lookup = contractLookup.get(destination.toLowerCase())
  if (!lookup) {
    return {
      contractLabel: null,
      functionName: transaction.input === '0x' ? 'value transfer' : 'contract call',
    }
  }

  try {
    const description = lookup.iface.parseTransaction({
      data: transaction.input,
      value: parseHexBigInt(transaction.value),
    })
    return {
      contractLabel: lookup.label,
      functionName: description?.name ?? 'contract call',
    }
  } catch {
    return { contractLabel: lookup.label, functionName: 'contract call' }
  }
}

async function loadVotingContractState(
  provider: ethers.JsonRpcProvider,
  address: string | null,
): Promise<ContractSummary> {
  const normalizedAddress = normalizeAddress(address)
  if (!normalizedAddress) {
    return unavailableContract('The voting contract is not configured.', null)
  }

  const hasCode = await deployedCodeExists(provider, normalizedAddress)
  if (!hasCode) {
    return unavailableContract('No bytecode is deployed at the configured voting contract address.', normalizedAddress)
  }

  try {
    const [owner, verifier, protocolElectionId, merkleRoot, snapshotHash, k, votingStartsAt, votingEndsAt, phase, expectedPublicInputCount, threshold, numAuth, voteCount, partialCount, finalized] = await Promise.all([
      callView(provider, normalizedAddress, votingInterface, 'owner', [], (result) => normalizeAddress(result[0]) ?? '-'),
      callView(provider, normalizedAddress, votingInterface, 'verifier', [], (result) => normalizeAddress(result[0])),
      callView(provider, normalizedAddress, votingInterface, 'protocolElectionId', [], (result) => toHex32(result[0])),
      callView(provider, normalizedAddress, votingInterface, 'merkleRoot', [], (result) => toHex32(result[0])),
      callView(provider, normalizedAddress, votingInterface, 'snapshotHash', [], (result) => toHex32(result[0])),
      callView(provider, normalizedAddress, votingInterface, 'k', [], (result) => toSafeNumber(result[0])),
      callView(provider, normalizedAddress, votingInterface, 'votingStartsAt', [], (result) => new Date(toSafeNumber(result[0]) * 1000).toISOString()),
      callView(provider, normalizedAddress, votingInterface, 'votingEndsAt', [], (result) => new Date(toSafeNumber(result[0]) * 1000).toISOString()),
      callView(provider, normalizedAddress, votingInterface, 'currentPhase', [], (result) => describeVotingContractPhase(result[0])),
      callView(provider, normalizedAddress, votingInterface, 'expectedPublicInputCount', [], (result) => toSafeNumber(result[0])),
      callView(provider, normalizedAddress, votingInterface, 'threshold', [], (result) => toSafeNumber(result[0])),
      callView(provider, normalizedAddress, votingInterface, 'numAuth', [], (result) => toSafeNumber(result[0])),
      callView(provider, normalizedAddress, votingInterface, 'voteCount', [], (result) => toSafeNumber(result[0])),
      callView(provider, normalizedAddress, votingInterface, 'partialCount', [], (result) => toSafeNumber(result[0])),
      callView(provider, normalizedAddress, votingInterface, 'finalized', [], (result) => Boolean(result[0])),
    ])

    let messagePointCount: number | null = null
    if (finalized) {
      messagePointCount = await callView(
        provider,
        normalizedAddress,
        votingInterface,
        'getAllMessagePoints',
        [],
        (result) => Array.isArray(result[0]) ? result[0].length : 0,
      )
    }

    const ciphertexts = await loadCiphertexts(provider, normalizedAddress, k)

    return {
      available: true,
      address: normalizedAddress,
      owner,
      verifier,
      protocolElectionId,
      merkleRoot,
      snapshotHash,
      candidateCount: k,
      votingStartsAt,
      votingEndsAt,
      phase,
      expectedPublicInputCount,
      threshold,
      authorityCount: numAuth,
      partialCount,
      voteCount,
      finalized,
      messagePointCount,
      ciphertexts,
      tallyStatus: finalized
        ? `Finalized (${messagePointCount ?? 0} message points)`
        : phase === 'Pending'
          ? 'Voting window has not opened yet'
          : phase === 'VotingOpen'
            ? 'Voting is open'
            : `${partialCount}/${threshold} partial decryptions collected`,
      error: null,
    }
  } catch (error) {
    return unavailableContract(asErrorMessage(error), normalizedAddress)
  }
}

async function loadVerifierState(
  provider: ethers.JsonRpcProvider,
  address: string | null,
): Promise<VerifierSummary> {
  const normalizedAddress = normalizeAddress(address)
  if (!normalizedAddress) {
    return unavailableVerifier('The verifier contract is not configured.', null)
  }

  const hasCode = await deployedCodeExists(provider, normalizedAddress)
  if (!hasCode) {
    return unavailableVerifier('No bytecode is deployed at the configured verifier address.', normalizedAddress)
  }

  try {
    const [nPub, owner] = await Promise.all([
      callView(provider, normalizedAddress, verifierInterface, 'nPub', [], (result) => toSafeNumber(result[0])),
      safeCallView(provider, normalizedAddress, verifierInterface, 'owner', [], (result) => normalizeAddress(result[0])),
    ])

    return {
      available: true,
      address: normalizedAddress,
      owner,
      nPub,
      candidateCount: nPub !== null && nPub >= 5 && (nPub - 5) % 4 === 0 ? (nPub - 5) / 4 : null,
      error: null,
    }
  } catch (error) {
    return unavailableVerifier(asErrorMessage(error), normalizedAddress)
  }
}

async function loadEvents(
  provider: ethers.JsonRpcProvider,
  fromBlock: number,
  toBlock: number,
  contract: ContractSummary,
  blockTimestampMap: ReadonlyMap<number, number>,
): Promise<readonly EventSummary[]> {
  if (!contract.available || !contract.address) {
    return []
  }

  const rawLogs = await safeProviderCall<readonly RawLog[]>(provider, 'eth_getLogs', [{
    fromBlock: ethers.toQuantity(fromBlock),
    toBlock: ethers.toQuantity(toBlock),
    address: contract.address,
  }], [])
  const timestampMap = new Map(blockTimestampMap)
  await hydrateLogTimestamps(provider, rawLogs, timestampMap)

  return rawLogs
    .map((log) => parseVotingEvent(log, timestampMap))
    .filter((event): event is EventSummary => event !== null)
    .sort((left, right) => {
      if (left.blockNumber !== right.blockNumber) {
        return right.blockNumber - left.blockNumber
      }
      return right.logIndex - left.logIndex
    })
}

async function hydrateLogTimestamps(
  provider: ethers.JsonRpcProvider,
  rawLogs: readonly RawLog[],
  timestampMap: Map<number, number>,
): Promise<void> {
  const missingBlockNumbers = Array.from(new Set(
    rawLogs
      .map((log) => parseHexNumber(log.blockNumber))
      .filter((blockNumber) => !timestampMap.has(blockNumber)),
  ))

  await Promise.all(missingBlockNumbers.map(async (blockNumber) => {
    const block = await safeProviderCall<{ readonly timestamp?: string } | null>(
      provider,
      'eth_getBlockByNumber',
      [ethers.toQuantity(blockNumber), false],
      null,
    )
    if (block?.timestamp) {
      timestampMap.set(blockNumber, parseHexNumber(block.timestamp))
    }
  }))
}

function parseVotingEvent(
  log: RawLog,
  blockTimestampMap: ReadonlyMap<number, number>,
): EventSummary | null {
  try {
    const parsed = votingInterface.parseLog({ topics: [...log.topics], data: log.data })
    if (!parsed) {
      return null
    }

    const details = parsed.fragment.inputs.reduce<Record<string, string | string[] | boolean>>((accumulator, input, index) => {
      const label = input.name || `arg${index}`
      accumulator[label] = normalizeEventValue(parsed.args[index])
      return accumulator
    }, {})

    const blockNumber = parseHexNumber(log.blockNumber)
    return {
      name: parsed.name,
      contractLabel: 'VotingContract',
      address: normalizeAddress(log.address) ?? log.address,
      blockNumber,
      timestamp: blockTimestampMap.get(blockNumber) ?? null,
      logIndex: parseHexNumber(log.logIndex),
      transactionHash: log.transactionHash,
      summary: summarizeEvent(parsed.name, details),
      details,
    }
  } catch {
    return null
  }
}

function summarizeEvent(name: string, details: Record<string, string | string[] | boolean>): string {
  if (name === 'VoteCast') {
    return `Accepted vote with nullifier ${shortHex(String(details.nullifier ?? '-'), 8)}.`
  }
  if (name === 'PartialDecryptionSubmitted') {
    return `Partial decryption submitted by authority ${String(details.authorityIndex ?? '-')}.`
  }
  if (name === 'TallyFinalized') {
    return 'Tally finalized on-chain.'
  }
  return `Detected ${name} event.`
}

async function deployedCodeExists(provider: ethers.JsonRpcProvider, address: string): Promise<boolean> {
  const code = await provider.send('eth_getCode', [address, 'latest']) as string
  return code !== '0x'
}

async function callView<T>(
  provider: ethers.JsonRpcProvider,
  address: string,
  iface: ethers.Interface,
  fragment: string,
  args: readonly unknown[],
  mapResult: (result: ethers.Result) => T,
): Promise<T> {
  const data = iface.encodeFunctionData(fragment, args)
  const rawResult = await provider.send('eth_call', [{ to: address, data }, 'latest']) as string
  const decoded = iface.decodeFunctionResult(fragment, rawResult)
  return mapResult(decoded)
}

async function safeCallView<T>(
  provider: ethers.JsonRpcProvider,
  address: string,
  iface: ethers.Interface,
  fragment: string,
  args: readonly unknown[],
  mapResult: (result: ethers.Result) => T,
): Promise<T | null> {
  try {
    return await callView(provider, address, iface, fragment, args, mapResult)
  } catch {
    return null
  }
}

async function safeProviderCall<T>(
  provider: ethers.JsonRpcProvider,
  method: string,
  params: readonly unknown[],
  fallback: T,
): Promise<T> {
  try {
    return await provider.send(method, [...params]) as T
  } catch {
    return fallback
  }
}

async function loadCiphertexts(
  provider: ethers.JsonRpcProvider,
  address: string,
  candidateCount: number | null,
): Promise<readonly CiphertextEntry[]> {
  if (!candidateCount || candidateCount <= 0) {
    return []
  }

  const results = await Promise.all(
    Array.from({ length: candidateCount }, (_, i) =>
      safeCallView(provider, address, votingInterface, 'getCiphertext', [i], (result) => ({
        candidateIndex: i,
        Rx: `0x${parseHexBigInt(result[0]).toString(16).padStart(64, '0')}`,
        Ry: `0x${parseHexBigInt(result[1]).toString(16).padStart(64, '0')}`,
        Cx: `0x${parseHexBigInt(result[2]).toString(16).padStart(64, '0')}`,
        Cy: `0x${parseHexBigInt(result[3]).toString(16).padStart(64, '0')}`,
      } satisfies CiphertextEntry)),
    ),
  )

  return results.filter((entry): entry is CiphertextEntry => entry !== null)
}

function unavailableContract(message: string, address: string | null): ContractSummary {
  return {
    available: false,
    address,
    owner: null,
    verifier: null,
    protocolElectionId: null,
    merkleRoot: null,
    snapshotHash: null,
    candidateCount: null,
    votingStartsAt: null,
    votingEndsAt: null,
    phase: null,
    expectedPublicInputCount: null,
    threshold: null,
    authorityCount: null,
    partialCount: null,
    voteCount: null,
    finalized: null,
    messagePointCount: null,
    ciphertexts: [],
    tallyStatus: 'Contract unavailable',
    error: message,
  }
}

function unavailableVerifier(message: string, address: string | null): VerifierSummary {
  return {
    available: false,
    address,
    owner: null,
    nPub: null,
    candidateCount: null,
    error: message,
  }
}

function getProvider(rpcPath: string, chainId: number | null): ethers.JsonRpcProvider {
  const absoluteUrl = resolveRpcUrl(rpcPath)
  const cacheKey = `${absoluteUrl}|${chainId ?? 'auto'}`
  const cached = providerCache.get(cacheKey)
  if (cached) {
    return cached
  }

  const network = chainId !== null ? ethers.Network.from(chainId) : undefined
  const provider = network
    ? new ethers.JsonRpcProvider(absoluteUrl, network, { staticNetwork: network })
    : new ethers.JsonRpcProvider(absoluteUrl)
  providerCache.set(cacheKey, provider)
  return provider
}

function optionalEnv(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null
}

function parsePositiveInteger(value: unknown, fallback: number): number {
  const parsed = Number.parseInt(typeof value === 'string' ? value : '', 10)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback
}

function normalizeAddress(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0) {
    return null
  }

  try {
    return ethers.getAddress(value)
  } catch {
    return null
  }
}

function parseHexNumber(value: unknown): number {
  if (typeof value === 'number') {
    return value
  }
  if (typeof value !== 'string' || value.length === 0) {
    return 0
  }
  return Number.parseInt(value, 16)
}

function parseHexBigInt(value: unknown): bigint {
  if (typeof value === 'bigint') {
    return value
  }
  if (typeof value === 'number') {
    return BigInt(value)
  }
  if (typeof value !== 'string' || value.length === 0) {
    return 0n
  }
  return BigInt(value)
}

function parseLooseNumber(value: unknown): number {
  if (typeof value === 'number') {
    return value
  }
  if (typeof value === 'string') {
    if (value.startsWith('0x')) {
      return Number.parseInt(value, 16)
    }
    return Number.parseInt(value, 10)
  }
  return 0
}

function toSafeNumber(value: unknown): number {
  return Number.parseInt(String(value), 10)
}

function toHex32(value: unknown): string {
  return ethers.toBeHex(parseHexBigInt(value), 32)
}

function normalizeEventValue(value: unknown): string | string[] | boolean {
  if (typeof value === 'boolean') {
    return value
  }
  if (typeof value === 'bigint') {
    return value > BigInt(Number.MAX_SAFE_INTEGER)
      ? `0x${value.toString(16).padStart(64, '0')}`
      : value.toString()
  }
  if (typeof value === 'number') {
    return String(value)
  }
  if (typeof value === 'string') {
    return value
  }
  if (Array.isArray(value)) {
    return value.map((entry) => {
      if (typeof entry === 'bigint') {
        return entry > BigInt(Number.MAX_SAFE_INTEGER)
          ? `0x${entry.toString(16).padStart(64, '0')}`
          : entry.toString()
      }
      return String(entry)
    })
  }
  return String(value)
}

function asErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message
  }
  return String(error)
}

function shortHex(value: string, visible: number): string {
  if (value.length <= visible * 2) {
    return value
  }
  return `${value.slice(0, visible)}...${value.slice(-visible)}`
}

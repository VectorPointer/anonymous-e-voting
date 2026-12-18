import type { Result } from './result'
import type { MerklePathBundle, VoteReceipt } from '../types'

const DB_NAME = 'pti-voter-v2'
const DB_VERSION = 2
const STORE_IDENTITIES = 'secrets'
const STORE_MERKLE_PATHS = 'merkle-paths'
const STORE_RECEIPTS = 'receipts'

export type UnlockFactor = { type: 'pin'; pin: string }

interface StoredIdentityRecord {
  portalElectionId: string
  sealedIdentity: Uint8Array
  commitment?: string
}

function isVoteReceipt(value: unknown): value is VoteReceipt {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false
  }

  const record = value as Record<string, unknown>
  if (typeof record.receiptId !== 'string'
    || typeof record.portalElectionId !== 'string'
    || typeof record.nullifier !== 'string'
    || typeof record.merkleRoot !== 'string'
    || typeof record.acceptedAt !== 'string'
    || (record.txHash !== null && typeof record.txHash !== 'string')) {
    return false
  }

  if (!record.signature || typeof record.signature !== 'object' || Array.isArray(record.signature)) {
    return false
  }

  const signature = record.signature as Record<string, unknown>
  return signature.algorithm === 'HMAC-SHA256' && typeof signature.value === 'string'
}

type HexValue = string | { toHex(): string }

let dbInstance: IDBDatabase | null = null
let dbOpeningPromise: Promise<IDBDatabase> | null = null

function getDB(): Promise<IDBDatabase> {
  if (dbInstance) {
    return Promise.resolve(dbInstance)
  }
  if (dbOpeningPromise) {
    return dbOpeningPromise
  }

  dbOpeningPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION)
    
    request.onupgradeneeded = () => {
      const db = request.result
      for (const name of [STORE_IDENTITIES, STORE_MERKLE_PATHS, STORE_RECEIPTS]) {
        if (!db.objectStoreNames.contains(name)) {
          db.createObjectStore(name, { keyPath: 'portalElectionId' })
        }
      }
    }
    
    request.onsuccess = () => {
      const db = request.result
      
      db.onversionchange = () => {
        db.close()
        dbInstance = null
      }
      
      db.onclose = () => {
        dbInstance = null
      }
      
      dbInstance = db
      dbOpeningPromise = null
      resolve(db)
    }
    
    request.onblocked = () => {
      console.warn('IndexedDB upgrade blocked by another tab or old connection')
    }

    request.onerror = () => {
      dbOpeningPromise = null
      reject(new Error('Failed to open database'))
    }
  })

  return dbOpeningPromise
}

async function dbGet<T>(storeName: string, key: string): Promise<T | undefined> {
  const db = await getDB()
  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(storeName, 'readonly')
      const store = tx.objectStore(storeName)
      const request = store.get(key)
      
      request.onsuccess = () => resolve(request.result as T | undefined)
      request.onerror = () => reject(request.error)
    } catch (error) {
      reject(error)
    }
  })
}

async function dbPut<T>(storeName: string, value: T): Promise<void> {
  const db = await getDB()
  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(storeName, 'readwrite')
      const store = tx.objectStore(storeName)
      
      store.put(value)
      
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(new Error('Transaction aborted'))
    } catch (error) {
      reject(error)
    }
  })
}

export async function saveIdentity(
  portalElectionId: string,
  sealedIdentity: Uint8Array,
): Promise<Result<void>> {
  try {
    await dbPut<StoredIdentityRecord>(STORE_IDENTITIES, {
      portalElectionId,
      sealedIdentity: Uint8Array.from(sealedIdentity),
    })
    return { ok: true, value: undefined }
  } catch (err) {
    console.error('saveIdentity error:', err)
    return { ok: false, error: new Error('Failed to save protected voter identity') }
  }
}

export async function loadIdentity(
  portalElectionId: string,
): Promise<Result<Uint8Array>> {
  try {
    const record = await dbGet<StoredIdentityRecord>(STORE_IDENTITIES, portalElectionId)
    if (!record) {
      return { ok: false, error: new Error('No protected identity found for this election') }
    }

    if (!record.sealedIdentity) {
      return { ok: false, error: new Error('Stored voter identity is corrupted') }
    }

    return { ok: true, value: Uint8Array.from(record.sealedIdentity) }
  } catch {
    return { ok: false, error: new Error('Failed to load protected identity') }
  }
}

export async function saveCommitment(
  portalElectionId: string,
  commitment: HexValue,
): Promise<Result<void>> {
  try {
    const existing = await dbGet<StoredIdentityRecord>(STORE_IDENTITIES, portalElectionId)
    if (!existing) {
      return { ok: false, error: new Error('No protected identity found for this election') }
    }

    await dbPut<StoredIdentityRecord>(STORE_IDENTITIES, {
      ...existing,
      commitment: typeof commitment === 'string' ? commitment : commitment.toHex(),
    })

    return { ok: true, value: undefined }
  } catch {
    return { ok: false, error: new Error('Failed to save commitment') }
  }
}

export async function loadCommitment(portalElectionId: string): Promise<Result<string>> {
  try {
    const record = await dbGet<StoredIdentityRecord>(STORE_IDENTITIES, portalElectionId)
    if (!record?.commitment) {
      return { ok: false, error: new Error('No commitment found for this election') }
    }

    return { ok: true, value: record.commitment }
  } catch {
    return { ok: false, error: new Error('Failed to load commitment') }
  }
}

export async function hasIdentity(portalElectionId: string): Promise<boolean> {
  const record = await dbGet(STORE_IDENTITIES, portalElectionId)
  return record !== undefined
}

export async function saveMerklePath(path: MerklePathBundle): Promise<Result<void>> {
  try {
    await dbPut(STORE_MERKLE_PATHS, path)
    return { ok: true, value: undefined }
  } catch {
    return { ok: false, error: new Error('Failed to save Merkle path') }
  }
}

export async function loadMerklePath(portalElectionId: string): Promise<Result<MerklePathBundle>> {
  try {
    const path = await dbGet<MerklePathBundle>(STORE_MERKLE_PATHS, portalElectionId)
    if (!path) {
      return { ok: false, error: new Error('No Merkle path cached for this election') }
    }
    return { ok: true, value: path }
  } catch {
    return { ok: false, error: new Error('Failed to load Merkle path') }
  }
}

export async function hasMerklePath(portalElectionId: string): Promise<boolean> {
  const path = await dbGet(STORE_MERKLE_PATHS, portalElectionId)
  return path !== undefined
}

export async function saveReceipt(receipt: VoteReceipt): Promise<Result<void>> {
  try {
    await dbPut(STORE_RECEIPTS, receipt)
    return { ok: true, value: undefined }
  } catch {
    return { ok: false, error: new Error('Failed to save vote receipt') }
  }
}

export async function loadReceipt(portalElectionId: string): Promise<Result<VoteReceipt>> {
  try {
    const receipt = await dbGet<unknown>(STORE_RECEIPTS, portalElectionId)
    if (!receipt) {
      return { ok: false, error: new Error('No vote receipt found for this election') }
    }
    if (!isVoteReceipt(receipt)) {
      return { ok: false, error: new Error('Stored vote receipt is corrupted or outdated') }
    }
    return { ok: true, value: receipt }
  } catch {
    return { ok: false, error: new Error('Failed to load vote receipt') }
  }
}

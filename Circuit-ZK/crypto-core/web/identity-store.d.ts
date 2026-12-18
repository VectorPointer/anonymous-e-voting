export interface SealedIdentityRecord {
  id: string
  blob: Uint8Array
  metadata: Record<string, unknown>
  updatedAt: number | null
}

export interface SealedIdentityListEntry {
  id: string
  metadata: Record<string, unknown>
  updatedAt: number | null
}

export interface IdentityStoreOptions {
  dbName?: string
  storeName?: string
  metadata?: Record<string, unknown>
}

export function saveSealedIdentity(
  identityId: string,
  sealedIdentity: Uint8Array | ArrayBuffer | ArrayBufferView,
  options?: IdentityStoreOptions,
): Promise<void>

export function loadSealedIdentity(
  identityId: string,
  options?: IdentityStoreOptions,
): Promise<SealedIdentityRecord | null>

export function deleteSealedIdentity(
  identityId: string,
  options?: IdentityStoreOptions,
): Promise<void>

export function listSealedIdentities(
  options?: IdentityStoreOptions,
): Promise<SealedIdentityListEntry[]>

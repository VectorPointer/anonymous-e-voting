import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadPrebuiltCryptoCore } from '../../../../Shared/crypto/node-build.js'
import { CryptoCoreUnavailableError } from '../domain/errors.js'

const serviceDir = path.dirname(fileURLToPath(import.meta.url))
const relayerRoot = path.resolve(serviceDir, '../..')
const workspaceRoot = path.resolve(relayerRoot, '../..')
let runtimePromise: Promise<unknown> | null = null

export async function getCryptoCoreRuntime(): Promise<unknown> {
  if (!runtimePromise) {
    runtimePromise = loadPrebuiltCryptoCore({ workspaceRoot }).catch((error) => {
      runtimePromise = null
      const reason = error instanceof Error ? error.message : String(error)
      throw new CryptoCoreUnavailableError(`prebuilt crypto-core runtime failed to load: ${reason}`)
    })
  }

  return runtimePromise
}

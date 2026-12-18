// Worker thread for CPU-intensive WASM crypto operations.
// Runs VoteSetup.create and Contract.generateVerifier off the main event loop
// so the backend can serve HTTP requests while artifacts are being built.
import { workerData, parentPort } from 'node:worker_threads'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadPrebuiltCryptoCore } from '../../../../Shared/crypto/node-build.js'

const WORKSPACE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..')
const FR_BYTES = 32

const { publicKeyHex } = workerData

try {
  const cryptoCore = await loadPrebuiltCryptoCore({ workspaceRoot: WORKSPACE_ROOT })

  let publicKey
  let tallyPublicKeyHex

  if (publicKeyHex) {
    publicKey = Buffer.from(publicKeyHex, 'hex')
    tallyPublicKeyHex = `0x${publicKeyHex}`
  } else {
    const tally = new cryptoCore.Tally()
    const keypairBytes = tally.generateKeyPair()
    publicKey = keypairBytes.slice(FR_BYTES)
    tallyPublicKeyHex = `0x${Buffer.from(publicKey).toString('hex')}`
  }

  const voteKeysBundle = cryptoCore.VoteSetup.create(publicKey)
  const verifierSource = new TextDecoder().decode(cryptoCore.Contract.generateVerifier(voteKeysBundle))

  parentPort.postMessage({
    ok: true,
    voteKeysBundleHex: Buffer.from(voteKeysBundle).toString('hex'),
    verifierSource,
    tallyPublicKeyHex,
  })
} catch (err) {
  parentPort.postMessage({
    ok: false,
    error: err instanceof Error ? err.message : String(err),
  })
}

/**
 * Local persistence for trustee artifacts, checkpoints and relay audit data.
 *
 * Secret files (checkpoints and local secrets) are encrypted at rest with
 * AES-256-GCM when a CHECKPOINT_PASSPHRASE is provided.
 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import * as crypto from 'node:crypto'
import type {
  TrusteeCeremonyTranscript,
  TrusteeLocalSecretArtifact,
  TrusteePublicArtifact,
} from '../../../../Shared/crypto/dkg-contracts.js'
import type { TallySessionSnapshot } from '../../../../Shared/crypto/tally-contracts.js'
import type { RelaySessionSnapshot, TrusteeRuntimeCheckpoint } from '../shared/types.js'

const DEFAULT_DATA_DIR = './data'
const PBKDF2_ITERATIONS = 200_000
const PBKDF2_KEY_LENGTH = 32
const PBKDF2_DIGEST = 'sha256'
const AES_ALGORITHM = 'aes-256-gcm'
const SALT_BYTES = 16
const IV_BYTES = 12
const AUTH_TAG_BYTES = 16

export class LocalStore {
  private readonly dataDir: string
  private readonly encryptionKey: Buffer | null

  constructor(dataDir?: string, passphrase?: string) {
    this.dataDir = dataDir ?? DEFAULT_DATA_DIR
    fs.mkdirSync(this.dataDir, { recursive: true })

    if (passphrase && passphrase.length > 0) {
      const salt = Buffer.alloc(SALT_BYTES, 0) // fixed salt per store — key derived deterministically
      this.encryptionKey = crypto.pbkdf2Sync(passphrase, salt, PBKDF2_ITERATIONS, PBKDF2_KEY_LENGTH, PBKDF2_DIGEST)
    } else {
      this.encryptionKey = null
    }
  }

  savePublicArtifact(artifact: TrusteePublicArtifact): string {
    const filepath = this.resolvePath('artifacts', `ceremony-${artifact.ceremonyId}-public.json`)
    this.writeJson(filepath, artifact)
    console.log(`[Store] Public artifact saved: ${filepath}`)
    return filepath
  }

  saveLocalSecret(artifact: TrusteeLocalSecretArtifact): string {
    const filepath = this.resolvePath('secrets', `ceremony-${artifact.ceremonyId}-${artifact.trusteeId}-secret.json`)
    this.writeEncrypted(filepath, artifact, 0o600)
    console.log(`[Store] Local secret saved: ${filepath} (mode 0600, encrypted=${this.encryptionKey !== null})`)
    return filepath
  }

  loadPublicArtifact(ceremonyId: string): TrusteePublicArtifact | null {
    return this.readJson<TrusteePublicArtifact>(
      this.resolvePath('artifacts', `ceremony-${ceremonyId}-public.json`),
    )
  }

  loadLocalSecret(ceremonyId: string, trusteeId: string): TrusteeLocalSecretArtifact | null {
    return this.readEncrypted<TrusteeLocalSecretArtifact>(
      this.resolvePath('secrets', `ceremony-${ceremonyId}-${trusteeId}-secret.json`),
    )
  }

  saveTrusteeCheckpoint(checkpoint: TrusteeRuntimeCheckpoint): string {
    const filepath = this.resolvePath('checkpoints', `ceremony-${checkpoint.ceremonyId}-${checkpoint.trusteeId}.json`)
    this.writeEncrypted(filepath, checkpoint, 0o600)
    console.log(`[Store] Trustee checkpoint saved: ${filepath} (encrypted=${this.encryptionKey !== null})`)
    return filepath
  }

  loadTrusteeCheckpoint(ceremonyId: string, trusteeId: string): TrusteeRuntimeCheckpoint | null {
    return this.readEncrypted<TrusteeRuntimeCheckpoint>(
      this.resolvePath('checkpoints', `ceremony-${ceremonyId}-${trusteeId}.json`),
    )
  }

  deleteTrusteeCheckpoint(ceremonyId: string, trusteeId: string): void {
    const filepath = this.resolvePath('checkpoints', `ceremony-${ceremonyId}-${trusteeId}.json`)
    if (fs.existsSync(filepath)) {
      fs.unlinkSync(filepath)
    }
  }

  saveRelaySessionSnapshot(snapshot: RelaySessionSnapshot): string {
    const filepath = this.resolvePath('relay', `ceremony-${snapshot.ceremonyId}-state.json`)
    this.writeJson(filepath, snapshot)
    return filepath
  }

  saveTranscript(transcript: TrusteeCeremonyTranscript): string {
    const filepath = this.resolvePath('relay', `ceremony-${transcript.ceremonyId}-transcript.json`)
    this.writeJson(filepath, transcript)
    console.log(`[Store] Relay transcript saved: ${filepath}`)
    return filepath
  }

  saveTallySessionSnapshot(snapshot: TallySessionSnapshot): string {
    const filepath = this.resolvePath('tally', `ceremony-${snapshot.ceremonyId}-state.json`)
    this.writeJson(filepath, snapshot)
    return filepath
  }

  private resolvePath(...segments: string[]): string {
    const filepath = path.join(this.dataDir, ...segments)
    fs.mkdirSync(path.dirname(filepath), { recursive: true })
    return filepath
  }

  private writeJson(filepath: string, value: unknown, mode?: number): void {
    const tmpFilepath = `${filepath}.${process.pid}.${Date.now()}.tmp`
    const payload = JSON.stringify(value, null, 2)
    fs.writeFileSync(tmpFilepath, payload, mode === undefined ? undefined : { mode })
    fs.renameSync(tmpFilepath, filepath)
  }

  private writeEncrypted(filepath: string, value: unknown, mode?: number): void {
    if (!this.encryptionKey) {
      this.writeJson(filepath, value, mode)
      return
    }

    const plaintext = JSON.stringify(value, null, 2)
    const iv = crypto.randomBytes(IV_BYTES)
    const cipher = crypto.createCipheriv(AES_ALGORITHM, this.encryptionKey, iv)
    const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
    const authTag = cipher.getAuthTag()

    // Format: base64(iv + authTag + ciphertext) with a header marker
    const combined = Buffer.concat([iv, authTag, encrypted])
    const output = `ENC:1:${combined.toString('base64')}`

    const tmpFilepath = `${filepath}.${process.pid}.${Date.now()}.tmp`
    fs.writeFileSync(tmpFilepath, output, mode === undefined ? undefined : { mode })
    fs.renameSync(tmpFilepath, filepath)
  }

  private readJson<T>(filepath: string): T | null {
    if (!fs.existsSync(filepath)) {
      return null
    }

    return JSON.parse(fs.readFileSync(filepath, 'utf-8')) as T
  }

  private readEncrypted<T>(filepath: string): T | null {
    if (!fs.existsSync(filepath)) {
      return null
    }

    const raw = fs.readFileSync(filepath, 'utf-8')

    if (!raw.startsWith('ENC:1:')) {
      // Symmetry with writeEncrypted: when no passphrase is configured,
      // files are persisted as plain JSON. Accept that format on read too.
      return JSON.parse(raw) as T
    }

    if (!this.encryptionKey) {
      throw new Error(`File ${filepath} is encrypted but no CHECKPOINT_PASSPHRASE is configured`)
    }

    const combined = Buffer.from(raw.slice('ENC:1:'.length), 'base64')
    const iv = combined.subarray(0, IV_BYTES)
    const authTag = combined.subarray(IV_BYTES, IV_BYTES + AUTH_TAG_BYTES)
    const ciphertext = combined.subarray(IV_BYTES + AUTH_TAG_BYTES)

    const decipher = crypto.createDecipheriv(AES_ALGORITHM, this.encryptionKey, iv)
    decipher.setAuthTag(authTag)
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf-8')

    return JSON.parse(plaintext) as T
  }
}

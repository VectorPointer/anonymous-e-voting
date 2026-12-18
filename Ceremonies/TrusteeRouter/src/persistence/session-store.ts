import * as fs from 'node:fs'
import * as path from 'node:path'

/**
 * On-disk snapshot store.
 *
 * Each ceremony kind writes into its own subdirectory so DKG and Tally
 * sessions never step on each other, and recovery can reason about them
 * independently. Writes are atomic (write-to-temp + rename) so a crashed
 * router cannot leave a partial JSON blob behind.
 */
export class SessionStore {
  constructor(private readonly baseDir: string) {
    fs.mkdirSync(baseDir, { recursive: true })
  }

  saveSnapshot(kind: 'dkg' | 'tally', sessionId: string, snapshot: unknown): void {
    const dir = path.join(this.baseDir, kind, sanitize(sessionId))
    fs.mkdirSync(dir, { recursive: true })
    const target = path.join(dir, 'session.json')
    writeJsonAtomically(target, snapshot)
  }

  saveArtifact(kind: 'dkg' | 'tally', sessionId: string, name: string, artifact: unknown): void {
    const dir = path.join(this.baseDir, kind, sanitize(sessionId))
    fs.mkdirSync(dir, { recursive: true })
    const target = path.join(dir, `${sanitize(name)}.json`)
    writeJsonAtomically(target, artifact)
  }

  readSnapshot<T = unknown>(kind: 'dkg' | 'tally', sessionId: string): T | null {
    const target = path.join(this.baseDir, kind, sanitize(sessionId), 'session.json')
    if (!fs.existsSync(target)) return null
    return JSON.parse(fs.readFileSync(target, 'utf-8')) as T
  }
}

function sanitize(value: string): string {
  return value.replace(/[^a-zA-Z0-9_.\-]/g, '_')
}

function writeJsonAtomically(target: string, payload: unknown): void {
  const tmp = `${target}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(payload, jsonReplacer, 2), 'utf-8')
  fs.renameSync(tmp, target)
}

function jsonReplacer(_key: string, value: unknown): unknown {
  if (typeof value === 'bigint') return value.toString()
  if (value instanceof Uint8Array) {
    return `0x${Buffer.from(value).toString('hex')}`
  }
  return value
}

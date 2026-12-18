import { access, readFile } from 'node:fs/promises'
import path from 'node:path'
import { ConfigurationMissingError } from '../domain/errors.js'

/**
 * Loads an election `vote-keys.bundle` from disk. Kept for local-dev
 * scenarios where the bundle is mounted directly.
 */
export async function loadVoteKeysBundle(bundlePath: string | null): Promise<Uint8Array | null> {
  if (!bundlePath) {
    return null
  }

  const resolved = path.resolve(bundlePath)
  try {
    await access(resolved)
  } catch (error) {
    throw new ConfigurationMissingError(
      `voteKeysBundlePath points to a missing or inaccessible file: ${resolved} (${error instanceof Error ? error.message : String(error)})`,
    )
  }

  let buffer: Buffer
  try {
    buffer = await readFile(resolved)
  } catch (error) {
    throw new ConfigurationMissingError(
      `Failed to read voteKeysBundlePath from ${resolved}: ${error instanceof Error ? error.message : String(error)}`,
    )
  }

  console.log(`[relayer] loaded vote-keys bundle (${buffer.length} bytes) from ${resolved}`)
  return new Uint8Array(buffer)
}

/**
 * Fetches an election `vote-keys.bundle` from a URL served by Backend.
 * The result is the raw bytes; callers are responsible for caching.
 */
export async function fetchVoteKeysBundleFromUrl(url: string): Promise<Uint8Array> {
  let response: Response
  try {
    response = await fetch(url)
  } catch (error) {
    throw new ConfigurationMissingError(
      `Failed to fetch vote-keys bundle from ${url}: ${error instanceof Error ? error.message : String(error)}`,
    )
  }

  if (!response.ok) {
    throw new ConfigurationMissingError(
      `Failed to fetch vote-keys bundle from ${url}: HTTP ${response.status} ${response.statusText}`,
    )
  }

  const buffer = await response.arrayBuffer()
  console.log(`[relayer] fetched vote-keys bundle (${buffer.byteLength} bytes) from ${url}`)
  return new Uint8Array(buffer)
}

import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, readFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import test from 'node:test'

const execFileAsync = promisify(execFile)
const scriptPath = fileURLToPath(new URL('../scripts/relayer-registry.mjs', import.meta.url))

async function runRegistry(args: string[]): Promise<void> {
  await execFileAsync(process.execPath, [scriptPath, ...args])
}

async function readRegistry(registryPath: string): Promise<Record<string, unknown>> {
  return JSON.parse(await readFile(registryPath, 'utf8')) as Record<string, unknown>
}

test('registry upsert-chain adds chains to the registry', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'relayer-registry-script-'))
  const registryPath = path.join(dir, 'registry.json')

  await runRegistry([
    'upsert-chain',
    '--registry-path', registryPath,
    '--chain-ref', 'premium-election-1',
    '--tier', 'premium',
    '--chain-id', '1337',
    '--rpc-url', 'http://127.0.0.1:8545',
    '--relayer-key-ref', 'env:RELAYER_KEY_1',
  ])
  await runRegistry([
    'upsert-chain',
    '--registry-path', registryPath,
    '--chain-ref', 'premium-election-2',
    '--tier', 'premium',
    '--chain-id', '1338',
    '--rpc-url', 'http://127.0.0.1:8546',
    '--relayer-key-ref', 'env:RELAYER_KEY_2',
  ])

  const registry = await readRegistry(registryPath)
  assert.equal((registry.chains as unknown[]).length, 2)
})


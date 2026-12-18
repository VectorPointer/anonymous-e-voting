import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import test from 'node:test'

const execFileAsync = promisify(execFile)
const scriptPath = fileURLToPath(new URL('../scripts/relayer-dev-env.mjs', import.meta.url))

function parseEnv(raw: string): Map<string, string> {
  const values = new Map<string, string>()
  for (const line of raw.split(/\r?\n/)) {
    const match = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line)
    if (match) values.set(match[1], match[2])
  }
  return values
}

test('write-local emits the canonical relayer env block and preserves user comments and unmanaged keys', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'relayer-dev-env-'))
  const envPath = path.join(dir, '.env')
  await writeFile(envPath, [
    '# keep this comment',
    'PORT=4999',
    'DATABASE_URL=postgresql://custom/custom',
    'CUSTOM_OPERATOR_NOTE=preserved',
    '',
  ].join('\n'), 'utf8')

  await execFileAsync(process.execPath, [
    scriptPath,
    'write-local',
    '--env-path', envPath,
    '--registry-path', '../.cache/relayer/registry.json',
    '--relayer-key-name', 'LOCALHOST_RELAYER_PRIVATE_KEY',
    '--relayer-key-value', '0x1111111111111111111111111111111111111111111111111111111111111111',
  ])

  const output = await readFile(envPath, 'utf8')
  const values = parseEnv(output)
  assert.match(output, /# keep this comment/)
  assert.equal(values.get('PORT'), '4999')
  assert.equal(values.get('DATABASE_URL'), 'postgresql://custom/custom')
  assert.equal(values.get('RELAYER_REGISTRY_PATH'), '../.cache/relayer/registry.json')
  assert.equal(values.get('LOCALHOST_RELAYER_PRIVATE_KEY'), '0x1111111111111111111111111111111111111111111111111111111111111111')
  assert.equal(values.get('RELAYER_RECEIPT_SIGNING_KEY'), 'dev-relayer-receipt-signing-key-change-in-production')
  assert.equal(values.get('CUSTOM_OPERATOR_NOTE'), 'preserved')
})

test('write-local writes a fresh env when the file does not exist yet', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'relayer-dev-env-'))
  const envPath = path.join(dir, 'nested', '.env')

  await execFileAsync(process.execPath, [
    scriptPath,
    'write-local',
    '--env-path', envPath,
    '--registry-path', '../.cache/relayer/registry.json',
    '--relayer-key-name', 'LOCALHOST_RELAYER_PRIVATE_KEY',
    '--relayer-key-value', '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  ])

  const output = await readFile(envPath, 'utf8')
  const values = parseEnv(output)
  assert.equal(values.get('PORT'), '4001')
  assert.equal(values.get('RELAYER_REGISTRY_PATH'), '../.cache/relayer/registry.json')
  assert.equal(values.get('LOCALHOST_RELAYER_PRIVATE_KEY'), '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')
  assert.equal(
    values.get('DATABASE_URL'),
    'postgresql://isego_relayer:isego_dev_password@127.0.0.1:5434/isego_relayer',
  )
})

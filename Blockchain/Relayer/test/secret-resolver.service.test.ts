import assert from 'node:assert/strict'
import test from 'node:test'
import { ConfigurationMissingError } from '../src/domain/errors.js'
import { EnvSecretResolver } from '../src/services/secret-resolver.service.js'

test('resolves env:VAR_NAME from process.env', async () => {
  const resolver = new EnvSecretResolver({ env: { MY_KEY: '0x1234' } })
  const result = await resolver.resolveSecret('env:MY_KEY')
  assert.equal(result, '0x1234')
})

test('rejects empty secret reference', async () => {
  const resolver = new EnvSecretResolver()
  await assert.rejects(
    () => resolver.resolveSecret(''),
    (error: unknown) => {
      assert.ok(error instanceof ConfigurationMissingError)
      assert.match(error.publicMessage, /non-empty/)
      return true
    },
  )
})

test('rejects reference without scheme', async () => {
  const resolver = new EnvSecretResolver()
  await assert.rejects(
    () => resolver.resolveSecret('NO_COLON'),
    (error: unknown) => {
      assert.ok(error instanceof ConfigurationMissingError)
      assert.match(error.publicMessage, /missing a scheme/)
      return true
    },
  )
})

test('rejects unsupported scheme', async () => {
  const resolver = new EnvSecretResolver()
  await assert.rejects(
    () => resolver.resolveSecret('vault:secret/key'),
    (error: unknown) => {
      assert.ok(error instanceof ConfigurationMissingError)
      assert.match(error.publicMessage, /not supported/)
      return true
    },
  )
})

test('rejects env: with no variable name', async () => {
  const resolver = new EnvSecretResolver()
  await assert.rejects(
    () => resolver.resolveSecret('env:'),
    (error: unknown) => {
      assert.ok(error instanceof ConfigurationMissingError)
      assert.match(error.publicMessage, /no variable name/)
      return true
    },
  )
})

test('rejects env: when the variable is not set', async () => {
  const resolver = new EnvSecretResolver({ env: {} })
  await assert.rejects(
    () => resolver.resolveSecret('env:MISSING_VAR'),
    (error: unknown) => {
      assert.ok(error instanceof ConfigurationMissingError)
      assert.match(error.publicMessage, /not set/)
      return true
    },
  )
})

test('rejects env: when the variable is empty string', async () => {
  const resolver = new EnvSecretResolver({ env: { EMPTY: '' } })
  await assert.rejects(
    () => resolver.resolveSecret('env:EMPTY'),
    (error: unknown) => {
      assert.ok(error instanceof ConfigurationMissingError)
      assert.match(error.publicMessage, /not set/)
      return true
    },
  )
})

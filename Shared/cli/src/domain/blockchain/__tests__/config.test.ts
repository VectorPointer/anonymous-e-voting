import { describe, it, expect } from 'vitest'
import { parseBlockchainConfig } from '../config.ts'
import type { EnvMap } from '../../../core/env-file.ts'

const BASE_DEV: EnvMap = Object.freeze({
  PTI_MODE: 'development-local',
  CHAIN_REF: 'dev-chain',
  CHAIN_ID: '1337',
  NETWORK_NAME: 'dev-network',
  RPC_URL: 'http://localhost:8545',
  RELAYER_ADMIN_URL: 'http://localhost:4000',
  BACKEND_BASE_URL: 'http://localhost:3000',
  BESU_BASE_DATA_DIR: '.local/besu',
  VALIDATOR_COUNT: '3',
})

const BASE_PROD: EnvMap = Object.freeze({
  ...BASE_DEV,
  PTI_MODE: 'production-isego',
  RPC_URL: 'https://rpc.example.com',
  RELAYER_ADMIN_URL: 'https://relayer.example.com',
  BACKEND_BASE_URL: 'https://backend.example.com',
  BESU_BASE_DATA_DIR: '/opt/pti/besu',
})

describe('parseBlockchainConfig', () => {
  it('parses valid dev config', () => {
    const cfg = parseBlockchainConfig(BASE_DEV, 'development-local', 'test-uuid')
    expect(cfg.portalElectionId).toBe('test-uuid')
    expect(cfg.chainRef).toBe('dev-chain')
    expect(cfg.chainId).toBe(1337)
    expect(cfg.validatorCount).toBe(3)
    expect(cfg.besuDataDir).toBe('.local/besu')
  })

  it('rejects empty portalElectionId', () => {
    expect(() => parseBlockchainConfig(BASE_DEV, 'development-local', ''))
      .toThrow('portalElectionId')
  })

  it('rejects non-integer CHAIN_ID', () => {
    const env: EnvMap = { ...BASE_DEV, CHAIN_ID: 'not-a-number' }
    expect(() => parseBlockchainConfig(env, 'development-local', 'uuid'))
      .toThrow('CHAIN_ID')
  })

  it('rejects CHAIN_ID of 0', () => {
    const env: EnvMap = { ...BASE_DEV, CHAIN_ID: '0' }
    expect(() => parseBlockchainConfig(env, 'development-local', 'uuid'))
      .toThrow('CHAIN_ID')
  })

  it('uses chainRef as networkName when NETWORK_NAME not set', () => {
    const env: EnvMap = { ...BASE_DEV }
    const { NETWORK_NAME: _, ...noName } = env as any
    const cfg = parseBlockchainConfig(noName, 'development-local', 'uuid')
    expect(cfg.networkName).toBe('dev-chain')
  })

  it('rejects non-https RPC_URL in production-isego', () => {
    const env: EnvMap = { ...BASE_PROD, RPC_URL: 'http://rpc.example.com' }
    expect(() => parseBlockchainConfig(env, 'production-isego', 'uuid'))
      .toThrow('RPC_URL')
  })

  it('rejects non-https RELAYER_ADMIN_URL in production-isego', () => {
    const env: EnvMap = { ...BASE_PROD, RELAYER_ADMIN_URL: 'http://relayer.example.com' }
    expect(() => parseBlockchainConfig(env, 'production-isego', 'uuid'))
      .toThrow('RELAYER_ADMIN_URL')
  })

  it('accepts http:// URLs in development-local', () => {
    const cfg = parseBlockchainConfig(BASE_DEV, 'development-local', 'uuid')
    expect(cfg.rpcUrl).toBe('http://localhost:8545')
  })

  it('rejects invalid VALIDATOR_COUNT', () => {
    const env: EnvMap = { ...BASE_DEV, VALIDATOR_COUNT: '0' }
    expect(() => parseBlockchainConfig(env, 'development-local', 'uuid'))
      .toThrow('VALIDATOR_COUNT')
  })

  it('uses default deploymentsDir when DEPLOYMENTS_DIR not set', () => {
    const cfg = parseBlockchainConfig(BASE_DEV, 'development-local', 'uuid')
    expect(cfg.deploymentsDir).toBe('.local/deployments')
  })
})

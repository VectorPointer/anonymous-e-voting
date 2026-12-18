import { describe, it, expect } from 'vitest'
import { parseCeremoniesConfig } from '../config.ts'
import type { EnvMap } from '../../../core/env-file.ts'

const BASE_DEV: EnvMap = Object.freeze({
  PTI_MODE: 'development-local',
  BACKEND_BASE_URL: 'http://localhost:3000',
  PTI_TRUSTEES: 'empresa,auditoria,isego',
  PTI_THRESHOLD: '2',
  TRUSTEES_DATA_DIR: '.local/trustees',
})

const BASE_PROD: EnvMap = Object.freeze({
  ...BASE_DEV,
  PTI_MODE: 'production-isego',
  BACKEND_BASE_URL: 'https://backend.example.com',
  RELAY_PUBLIC_HOST: 'relay.example.com',
  ROUTER_PUBLIC_HOST: 'router.example.com',
  TRUSTEE_IPS: '10.0.0.1,10.0.0.2,10.0.0.3',
  CHECKPOINT_PASSPHRASE: 'correct-horse-battery-staple',
})

describe('parseCeremoniesConfig', () => {
  it('parses valid dev config', () => {
    const cfg = parseCeremoniesConfig(BASE_DEV, 'development-local', 'test-uuid')
    expect(cfg.portalElectionId).toBe('test-uuid')
    expect(cfg.threshold).toBe(2)
    expect(cfg.trusteeIds).toEqual(['empresa', 'auditoria', 'isego'])
    expect(cfg.routerWsPort).toBe(8090)
    expect(cfg.relayPort).toBe(8080)
    expect(cfg.insecureLocalhost).toBe(true)
    expect(cfg.checkpointPassphrase).toBeNull()
  })

  it('canonizes TrusteeRouter WS port to 8090 when not set', () => {
    const cfg = parseCeremoniesConfig(BASE_DEV, 'development-local', 'uuid')
    expect(cfg.routerWsPort).toBe(8090)
  })

  it('canonizes DKG_RELAY_PORT to 8080 in dev mode when not set', () => {
    const cfg = parseCeremoniesConfig(BASE_DEV, 'development-local', 'uuid')
    expect(cfg.relayPort).toBe(8080)
  })

  it('canonizes ROUTER_WS_PORT to 8090 in production-isego when not set', () => {
    const cfg = parseCeremoniesConfig(BASE_PROD, 'production-isego', 'uuid')
    expect(cfg.routerWsPort).toBe(8090)
  })

  it('allows explicit ROUTER_WS_PORT override', () => {
    const env: EnvMap = { ...BASE_DEV, ROUTER_WS_PORT: '9000' }
    const cfg = parseCeremoniesConfig(env, 'development-local', 'uuid')
    expect(cfg.routerWsPort).toBe(9000)
  })

  it('rejects invalid ROUTER_WS_PORT', () => {
    const env: EnvMap = { ...BASE_DEV, ROUTER_WS_PORT: 'not-a-port' }
    expect(() => parseCeremoniesConfig(env, 'development-local', 'uuid'))
      .toThrow('ROUTER_WS_PORT')
  })

  it('rejects empty portalElectionId', () => {
    expect(() => parseCeremoniesConfig(BASE_DEV, 'development-local', ''))
      .toThrow('portalElectionId')
  })

  it('rejects fewer than 2 trustees', () => {
    const env: EnvMap = { ...BASE_DEV, PTI_TRUSTEES: 'singletrustee' }
    expect(() => parseCeremoniesConfig(env, 'development-local', 'uuid'))
      .toThrow('PTI_TRUSTEES')
  })

  it('rejects threshold above trustee count', () => {
    const env: EnvMap = { ...BASE_DEV, PTI_THRESHOLD: '5' }
    expect(() => parseCeremoniesConfig(env, 'development-local', 'uuid'))
      .toThrow('PTI_THRESHOLD')
  })

  it('requires RELAY_PUBLIC_HOST in production-isego', () => {
    const env: EnvMap = { ...BASE_PROD, RELAY_PUBLIC_HOST: '' }
    expect(() => parseCeremoniesConfig(env, 'production-isego', 'uuid'))
      .toThrow('RELAY_PUBLIC_HOST')
  })

  it('requires ROUTER_PUBLIC_HOST in production-isego', () => {
    const env: EnvMap = { ...BASE_PROD, ROUTER_PUBLIC_HOST: '' }
    expect(() => parseCeremoniesConfig(env, 'production-isego', 'uuid'))
      .toThrow('ROUTER_PUBLIC_HOST')
  })

  it('requires CHECKPOINT_PASSPHRASE in production-isego', () => {
    const env: EnvMap = { ...BASE_PROD, CHECKPOINT_PASSPHRASE: '' }
    expect(() => parseCeremoniesConfig(env, 'production-isego', 'uuid'))
      .toThrow('CHECKPOINT_PASSPHRASE')
  })

  it('requires CHECKPOINT_PASSPHRASE in external-operator', () => {
    const env: EnvMap = {
      ...BASE_PROD,
      PTI_MODE: 'external-operator',
      CHECKPOINT_PASSPHRASE: '',
    }
    expect(() => parseCeremoniesConfig(env, 'external-operator', 'uuid'))
      .toThrow('CHECKPOINT_PASSPHRASE')
  })

  it('rejects CEREMONIES_INSECURE=1 in production-isego', () => {
    const env: EnvMap = { ...BASE_PROD, CEREMONIES_INSECURE: '1' }
    expect(() => parseCeremoniesConfig(env, 'production-isego', 'uuid'))
      .toThrow('CEREMONIES_INSECURE')
  })

  it('uses localhost-insecure transport policy in development-local', () => {
    const cfg = parseCeremoniesConfig(BASE_DEV, 'development-local', 'uuid')
    expect(cfg.insecureLocalhost).toBe(true)
  })

  it('accepts CEREMONIES_INSECURE=1 in development-local', () => {
    const env: EnvMap = { ...BASE_DEV, CEREMONIES_INSECURE: '1' }
    const cfg = parseCeremoniesConfig(env, 'development-local', 'uuid')
    expect(cfg.insecureLocalhost).toBe(true)
  })

  it('rejects public http backend URLs in development-local', () => {
    const env: EnvMap = { ...BASE_DEV, BACKEND_BASE_URL: 'http://backend.example.com' }
    expect(() => parseCeremoniesConfig(env, 'development-local', 'uuid'))
      .toThrow('localhost/loopback')
  })

  it('rejects public relay hosts in development-local', () => {
    const env: EnvMap = { ...BASE_DEV, RELAY_PUBLIC_HOST: 'relay.example.com' }
    expect(() => parseCeremoniesConfig(env, 'development-local', 'uuid'))
      .toThrow('localhost/loopback')
  })

  it('parses trustee IPs from TRUSTEE_IPS', () => {
    const env: EnvMap = { ...BASE_DEV, TRUSTEE_IPS: '10.0.0.1,10.0.0.2,10.0.0.3' }
    const cfg = parseCeremoniesConfig(env, 'development-local', 'uuid')
    expect(cfg.trusteeIps).toEqual(['10.0.0.1', '10.0.0.2', '10.0.0.3'])
  })

  it('defaults trusteeIps to localhost per trustee when TRUSTEE_IPS not set', () => {
    const cfg = parseCeremoniesConfig(BASE_DEV, 'development-local', 'uuid')
    expect(cfg.trusteeIps).toEqual(['127.0.0.1', '127.0.0.1', '127.0.0.1'])
  })

  it('rejects TRUSTEE_IPS count mismatch', () => {
    const env: EnvMap = { ...BASE_DEV, TRUSTEE_IPS: '127.0.0.1' }
    expect(() => parseCeremoniesConfig(env, 'development-local', 'uuid'))
      .toThrow('TRUSTEE_IPS')
  })

  it('requires TRUSTEE_IPS in production-isego', () => {
    const { TRUSTEE_IPS: _trusteeIps, ...env } = BASE_PROD
    expect(() => parseCeremoniesConfig(env, 'production-isego', 'uuid'))
      .toThrow('TRUSTEE_IPS')
  })

  it('stores checkpointPassphrase when provided', () => {
    const env: EnvMap = { ...BASE_DEV, CHECKPOINT_PASSPHRASE: 'secret' }
    const cfg = parseCeremoniesConfig(env, 'development-local', 'uuid')
    expect(cfg.checkpointPassphrase).toBe('secret')
  })
})

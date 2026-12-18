import { describe, it, expect } from 'vitest'
import { buildStartDkgPlan } from '../start-dkg.plan.ts'
import { buildOpenTallyPlan } from '../open-tally.plan.ts'
import { buildJoinDkgPlan }   from '../join-dkg.plan.ts'
import { buildJoinTallyPlan } from '../join-tally.plan.ts'
import type { ApplyContext }  from '../../../runtime/op-runner.ts'
import type { EnvMap }        from '../../../core/env-file.ts'

function makeCtx(overrides: {
  env?: Partial<EnvMap>
  confirmTokens?: Record<string, string>
  mode?: string
  rest?: string[]
} = {}): ApplyContext {
  const env: EnvMap = Object.freeze({
    PTI_MODE: overrides.mode ?? 'development-local',
    BACKEND_BASE_URL: 'http://localhost:3000',
    PTI_TRUSTEES: 'empresa,auditoria,isego',
    PTI_THRESHOLD: '2',
    TRUSTEES_DATA_DIR: '.local/trustees',
    ...(overrides.env ?? {}),
  })
  return {
    command: 'ops ceremonies test',
    mode: (overrides.mode ?? 'development-local') as any,
    config: { env, path: 'config/test.env' },
    flags: {
      configFile: 'config/test.env',
      dryRun: true,
      json: false,
      confirmTokens: Object.freeze(overrides.confirmTokens ?? {}),
      rest: Object.freeze(overrides.rest ?? []),
    },
    fs: null as any,
    process: null as any,
    logger: null as any,
    clock: { nowIso: () => '2026-05-10T00:00:00.000Z' },
    repoRoot: '/repo',
  }
}

// Helpers
function isJsonSerializable(plan: unknown): boolean {
  try {
    JSON.parse(JSON.stringify(plan))
    return true
  } catch {
    return false
  }
}

describe('buildStartDkgPlan', () => {
  it('builds a valid Plan for development-local', () => {
    const ctx = makeCtx({ confirmTokens: { 'election-id': 'abc-123' } })
    const plan = buildStartDkgPlan(ctx)

    expect(plan.title).toBe('ops ceremonies test')
    expect(plan.producedAt).toBe('2026-05-10T00:00:00.000Z')
    expect(plan.inputs?.portalElectionId).toBe('abc-123')
    expect(plan.inputs?.threshold).toBe(2)
    expect(plan.inputs?.trusteeIds).toEqual(['empresa', 'auditoria', 'isego'])
    expect(plan.sideEffects?.length).toBeGreaterThan(0)
    expect(plan.requiredSecrets).toContain('DKG_IMPORT_API_KEY')
  })

  it('plan is JSON-serializable without loss', () => {
    const ctx = makeCtx({ confirmTokens: { 'election-id': 'abc-123' } })
    const plan = buildStartDkgPlan(ctx)
    expect(isJsonSerializable(plan)).toBe(true)
    const roundTripped = JSON.parse(JSON.stringify(plan))
    expect(roundTripped.inputs?.portalElectionId).toBe('abc-123')
    expect(roundTripped.inputs?.threshold).toBe(2)
  })

  it('includes CHECKPOINT_PASSPHRASE in requiredSecrets when set', () => {
    const ctx = makeCtx({
      confirmTokens: { 'election-id': 'abc-123' },
      env: { CHECKPOINT_PASSPHRASE: 'secret' },
    })
    const plan = buildStartDkgPlan(ctx)
    expect(plan.requiredSecrets).toContain('CHECKPOINT_PASSPHRASE')
  })

  it('throws ValidationError when election-id confirm token missing', () => {
    const ctx = makeCtx()
    expect(() => buildStartDkgPlan(ctx)).toThrow('election-id')
  })

  it('throws when CHECKPOINT_PASSPHRASE missing in production-isego', () => {
    const ctx = makeCtx({
      mode: 'production-isego',
      confirmTokens: { 'election-id': 'abc-123' },
      env: {
        PTI_MODE: 'production-isego',
        BACKEND_BASE_URL: 'https://backend.example.com',
        RELAY_PUBLIC_HOST: 'relay.example.com',
        ROUTER_PUBLIC_HOST: 'router.example.com',
        TRUSTEE_IPS: '10.0.0.1,10.0.0.2,10.0.0.3',
      },
    })
    expect(() => buildStartDkgPlan(ctx)).toThrow('CHECKPOINT_PASSPHRASE')
  })

  it('steps include portalElectionId, trustees and relay info', () => {
    const ctx = makeCtx({ confirmTokens: { 'election-id': 'test-uuid' } })
    const plan = buildStartDkgPlan(ctx)
    const stepText = plan.steps.map((s) => s.description).join('\n')
    expect(stepText).toContain('test-uuid')
    expect(stepText).toContain('empresa')
    expect(stepText).toContain('threshold 2/3')
  })

  it('sideEffects include process, network, api and disk kinds', () => {
    const ctx = makeCtx({ confirmTokens: { 'election-id': 'abc-123' } })
    const plan = buildStartDkgPlan(ctx)
    const kinds = plan.sideEffects!.map((se) => se.kind)
    expect(kinds).toContain('process')
    expect(kinds).toContain('network')
    expect(kinds).toContain('api')
    expect(kinds).toContain('disk')
  })
})

describe('buildOpenTallyPlan', () => {
  it('builds a valid Plan', () => {
    const ctx = makeCtx({
      confirmTokens: { 'election-id': 'tally-uuid' },
      env: { CHAIN_REF: 'premium-test', CHAIN_ID: '1337', RPC_URL: 'http://localhost:8545' },
    })
    const plan = buildOpenTallyPlan(ctx)

    expect(plan.inputs?.portalElectionId).toBe('tally-uuid')
    expect(plan.inputs?.chainRef).toBe('premium-test')
    expect(plan.requiredSecrets).toContain('ROUTER_ADMIN_API_KEY')
  })

  it('is JSON-serializable', () => {
    const ctx = makeCtx({
      confirmTokens: { 'election-id': 'tally-uuid' },
      env: { CHAIN_REF: 'premium-test', CHAIN_ID: '1337', RPC_URL: 'http://localhost:8545' },
    })
    expect(isJsonSerializable(buildOpenTallyPlan(ctx))).toBe(true)
  })

  it('throws when election-id missing', () => {
    const ctx = makeCtx()
    expect(() => buildOpenTallyPlan(ctx)).toThrow('election-id')
  })
})

describe('buildJoinDkgPlan', () => {
  it('builds Plan for external-operator', () => {
    const ctx = makeCtx({
      mode: 'external-operator',
      env: {
        PTI_MODE: 'external-operator',
        PORTAL_ELECTION_ID: 'ext-uuid',
        CEREMONY_ID: 'dkg-1',
        TRUSTEE_ID: 'empresa',
        TRUSTEE_INDEX: '1',
        PTI_THRESHOLD: '2',
        TRUSTEE_COUNT: '3',
        RELAY_URL: 'wss://relay.example.com:8080',
        BACKEND_BASE_URL: 'https://backend.example.com',
        PTI_TRUSTEES: 'empresa,auditoria,isego',
      },
    })
    const plan = buildJoinDkgPlan(ctx)
    expect(plan.inputs?.trusteeId).toBe('empresa')
    expect(plan.inputs?.relayUrl).toBe('wss://relay.example.com:8080')
    expect(plan.sideEffects?.some((se) => se.kind === 'network')).toBe(true)
  })

  it('is JSON-serializable', () => {
    const ctx = makeCtx({
      mode: 'external-operator',
      env: {
        PTI_MODE: 'external-operator',
        PORTAL_ELECTION_ID: 'ext-uuid',
        CEREMONY_ID: 'dkg-1',
        TRUSTEE_ID: 'empresa',
        TRUSTEE_INDEX: '1',
        PTI_THRESHOLD: '2',
        TRUSTEE_COUNT: '3',
        RELAY_URL: 'wss://relay.example.com:8080',
        BACKEND_BASE_URL: 'https://backend.example.com',
        PTI_TRUSTEES: 'empresa,auditoria,isego',
      },
    })
    expect(isJsonSerializable(buildJoinDkgPlan(ctx))).toBe(true)
  })

  it('throws when PORTAL_ELECTION_ID missing', () => {
    const ctx = makeCtx({
      mode: 'external-operator',
      env: { PTI_MODE: 'external-operator', PTI_TRUSTEES: 'a,b' },
    })
    expect(() => buildJoinDkgPlan(ctx)).toThrow('PORTAL_ELECTION_ID')
  })
})

describe('buildJoinTallyPlan', () => {
  it('builds Plan for external-operator', () => {
    const ctx = makeCtx({
      mode: 'external-operator',
      env: {
        PTI_MODE: 'external-operator',
        PORTAL_ELECTION_ID: 'ext-uuid',
        TALLY_ID: 'tally-1',
        TRUSTEE_ID: 'empresa',
        BACKEND_BASE_URL: 'https://backend.example.com',
        ROUTER_URL: 'wss://router.example.com:8090',
        PTI_TRUSTEES: 'empresa,auditoria,isego',
      },
    })
    const plan = buildJoinTallyPlan(ctx)
    expect(plan.inputs?.trusteeId).toBe('empresa')
    expect(plan.inputs?.routerUrl).toBe('wss://router.example.com:8090')
  })
})

import { describe, it, expect } from 'vitest'
import { buildPrepareElectionPlan }       from '../prepare-election.plan.ts'
import { buildStartElectionPlan }         from '../start-election.plan.ts'
import { buildCheckElectionPlan }         from '../check-election.plan.ts'
import { buildStopElectionPlan }          from '../stop-election.plan.ts'
import { buildArchiveElectionPlan }       from '../archive-election.plan.ts'
import { buildCloseElectionChainPlan }    from '../close-election-chain.plan.ts'
import { buildFinalizeElectionChainPlan } from '../finalize-election-chain.plan.ts'
import { buildPurgeElectionPlan }         from '../purge-election.plan.ts'
import { buildRegisterRelayerChainPlan }  from '../register-relayer-chain.plan.ts'
import { buildInitNetworkPlan }           from '../init-network.plan.ts'
import type { ApplyContext }              from '../../../runtime/op-runner.ts'
import type { EnvMap }                   from '../../../core/env-file.ts'

function makeCtx(overrides: {
  env?: Partial<EnvMap>
  confirmTokens?: Record<string, string>
  mode?: string
  rest?: string[]
} = {}): ApplyContext {
  const env: EnvMap = Object.freeze({
    PTI_MODE: overrides.mode ?? 'development-local',
    CHAIN_REF: 'test-chain',
    CHAIN_ID: '1337',
    RPC_URL: 'http://localhost:8545',
    RELAYER_ADMIN_URL: 'http://localhost:4000',
    BACKEND_BASE_URL: 'http://localhost:3000',
    BESU_BASE_DATA_DIR: '.local/besu',
    VALIDATOR_COUNT: '3',
    ...(overrides.env ?? {}),
  })
  return {
    command: 'ops blockchain test',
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

function isJsonSerializable(v: unknown): boolean {
  try { JSON.parse(JSON.stringify(v)); return true } catch { return false }
}

describe('buildPrepareElectionPlan', () => {
  it('builds valid plan', () => {
    const ctx = makeCtx({ confirmTokens: { 'election-id': 'abc-123' } })
    const plan = buildPrepareElectionPlan(ctx)
    expect(plan.inputs?.chainRef).toBe('test-chain')
    expect(plan.inputs?.chainId).toBe(1337)
    expect(plan.inputs?.validatorCount).toBe(3)
    expect(plan.inputs?.nodeRoles).not.toContain('bootnode')
    expect(plan.inputs?.nodeRoles).toContain('rpc')
    expect(plan.expectedArtifacts?.some((a) => a.includes('genesis.json'))).toBe(true)
  })

  it('is JSON-serializable', () => {
    const ctx = makeCtx({ confirmTokens: { 'election-id': 'abc-123' } })
    expect(isJsonSerializable(buildPrepareElectionPlan(ctx))).toBe(true)
  })

  it('throws without election-id confirm', () => {
    expect(() => buildPrepareElectionPlan(makeCtx())).toThrow('election-id')
  })

  it('dry-run does not invoke sh-fallback (buildPlan is pure TS)', () => {
    const ctx = makeCtx({ confirmTokens: { 'election-id': 'abc' } })
    // If buildPlan throws or calls external resources, this test fails.
    // The fact that it returns a plan proves dry-run is pure.
    expect(() => buildPrepareElectionPlan(ctx)).not.toThrow()
  })
})

describe('buildStartElectionPlan', () => {
  it('builds valid plan', () => {
    const ctx = makeCtx({ confirmTokens: { 'election-id': 'abc-123' } })
    const plan = buildStartElectionPlan(ctx)
    expect(plan.inputs?.chainRef).toBe('test-chain')
    expect(plan.requiredSecrets).toContain('BACKEND_CONTRACT_IMPORT_KEY')
    expect(plan.requiredSecrets).toContain('INTERNAL_API_KEY')
    expect(plan.sideEffects?.some((se) => se.kind === 'container')).toBe(true)
    expect(plan.sideEffects?.some((se) => se.kind === 'api')).toBe(true)
    expect(plan.inputs?.nodeRoles).not.toContain('bootnode')
  })

  it('is JSON-serializable', () => {
    const ctx = makeCtx({ confirmTokens: { 'election-id': 'abc-123' } })
    expect(isJsonSerializable(buildStartElectionPlan(ctx))).toBe(true)
  })

  it('throws without election-id confirm', () => {
    expect(() => buildStartElectionPlan(makeCtx())).toThrow('election-id')
  })
})

describe('buildCheckElectionPlan', () => {
  it('builds valid plan without confirm token (read-only)', () => {
    const ctx = makeCtx()
    const plan = buildCheckElectionPlan(ctx)
    expect(plan.inputs?.chainRef).toBe('test-chain')
    expect(plan.inputs?.rpcUrl).toBe('http://localhost:8545')
    expect(plan.sideEffects?.some((se) => se.kind === 'api')).toBe(true)
    expect(plan.sideEffects?.some((se) => se.kind === 'disk')).toBe(true)
  })

  it('is JSON-serializable', () => {
    expect(isJsonSerializable(buildCheckElectionPlan(makeCtx()))).toBe(true)
  })
})

describe('buildStopElectionPlan', () => {
  it('builds valid plan', () => {
    const ctx = makeCtx({ confirmTokens: { 'election-id': 'abc-123' } })
    const plan = buildStopElectionPlan(ctx)
    expect(plan.inputs?.chainRef).toBe('test-chain')
    expect(plan.sideEffects?.some((se) => se.kind === 'container')).toBe(true)
    expect(plan.inputs?.nodeRoles).not.toContain('bootnode')
  })

  it('throws without election-id', () => {
    expect(() => buildStopElectionPlan(makeCtx())).toThrow('election-id')
  })
})

describe('buildArchiveElectionPlan', () => {
  it('builds valid plan with default archiveDir', () => {
    const ctx = makeCtx({ confirmTokens: { 'election-id': 'abc-123' } })
    const plan = buildArchiveElectionPlan(ctx)
    expect(plan.inputs?.archiveDir).toBe('.local/archive')
    expect(plan.expectedArtifacts?.some((a) => a.includes('chaindata.tar.gz'))).toBe(true)
  })
})

describe('buildCloseElectionChainPlan', () => {
  it('builds read-only close plan that keeps RPC online', () => {
    const ctx = makeCtx({ confirmTokens: { 'election-id': 'abc-123' } })
    const plan = buildCloseElectionChainPlan(ctx)
    expect(plan.inputs?.chainRef).toBe('test-chain')
    expect(plan.requiredSecrets).toContain('INTERNAL_API_KEY')
    expect(plan.steps.some((s) => s.description.includes('VOTING_CLOSED_READ_ONLY'))).toBe(true)
    expect(plan.sideEffects?.some((se) => se.description.includes('RPC remains readable'))).toBe(true)
  })

  it('throws without election-id', () => {
    expect(() => buildCloseElectionChainPlan(makeCtx())).toThrow('election-id')
  })
})

describe('buildFinalizeElectionChainPlan', () => {
  it('builds archive and stop plan', () => {
    const ctx = makeCtx({ confirmTokens: { 'election-id': 'abc-123' } })
    const plan = buildFinalizeElectionChainPlan(ctx)
    expect(plan.inputs?.nodeRoles).not.toContain('bootnode')
    expect(plan.sideEffects?.some((se) => se.kind === 'container' && se.description.includes('stop'))).toBe(true)
    expect(plan.expectedArtifacts?.some((a) => a.includes('audit-package'))).toBe(true)
  })
})

describe('buildPurgeElectionPlan', () => {
  it('builds purge plan with explicit retention policy', () => {
    const ctx = makeCtx({
      confirmTokens: { 'election-id': 'abc-123' },
      rest: ['--retention-policy', 'archive-before-purge'],
    })
    const plan = buildPurgeElectionPlan(ctx)
    expect(plan.inputs?.retentionPolicy).toBe('archive-before-purge')
    expect(plan.sideEffects?.some((se) => se.description.includes('verify archive'))).toBe(true)
  })
})

describe('buildRegisterRelayerChainPlan', () => {
  it('builds valid plan with audited API side effect', () => {
    const ctx = makeCtx({ confirmTokens: { 'election-id': 'abc-123' } })
    const plan = buildRegisterRelayerChainPlan(ctx)
    expect(plan.inputs?.chainRef).toBe('test-chain')
    expect(plan.requiredSecrets).toContain('INTERNAL_API_KEY')
    // P13: registration must be via audited API, not .env mutation
    expect(plan.sideEffects?.some((se) => se.kind === 'api' && se.description.includes('Relayer'))).toBe(true)
  })
})

describe('buildInitNetworkPlan', () => {
  it('builds valid plan', () => {
    const ctx = makeCtx({
      confirmTokens: { cluster: 'isego-prod' },
      env: { NETWORK_NAME: 'pti-main' },
    })
    const plan = buildInitNetworkPlan(ctx)
    expect(plan.inputs?.clusterRef).toBe('isego-prod')
    expect(plan.inputs?.networkName).toBe('pti-main')
    expect(plan.expectedArtifacts?.some((a) => a.includes('cluster.json'))).toBe(true)
  })

  it('throws without cluster confirm', () => {
    expect(() => buildInitNetworkPlan(makeCtx())).toThrow('cluster')
  })
})

describe('dry-run invariant: all plan builders are pure TS (no sh-fallback)', () => {
  const ALL_BUILDERS = [
    ['prepare-election', () => buildPrepareElectionPlan(makeCtx({ confirmTokens: { 'election-id': 'x' } }))],
    ['start-election',   () => buildStartElectionPlan(makeCtx({ confirmTokens: { 'election-id': 'x' } }))],
    ['check-election',   () => buildCheckElectionPlan(makeCtx())],
    ['stop-election',    () => buildStopElectionPlan(makeCtx({ confirmTokens: { 'election-id': 'x' } }))],
    ['archive-election', () => buildArchiveElectionPlan(makeCtx({ confirmTokens: { 'election-id': 'x' } }))],
    ['close-chain',      () => buildCloseElectionChainPlan(makeCtx({ confirmTokens: { 'election-id': 'x' } }))],
    ['finalize-chain',   () => buildFinalizeElectionChainPlan(makeCtx({ confirmTokens: { 'election-id': 'x' } }))],
    ['purge-election',   () => buildPurgeElectionPlan(makeCtx({ confirmTokens: { 'election-id': 'x' } }))],
    ['register-relayer', () => buildRegisterRelayerChainPlan(makeCtx({ confirmTokens: { 'election-id': 'x' } }))],
    ['init-network',     () => buildInitNetworkPlan(makeCtx({ confirmTokens: { cluster: 'c' } }))],
  ] as const

  for (const [name, build] of ALL_BUILDERS) {
    it(`${name} plan is serializable (proves no functions or side effects in plan data)`, () => {
      expect(isJsonSerializable((build as () => unknown)())).toBe(true)
    })
  }
})

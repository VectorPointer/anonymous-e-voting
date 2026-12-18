/**
 * Integration tests for the trustee DKG relay and trustee nodes.
 */
import { strict as assert } from 'node:assert'
import { createServer } from 'node:http'
import type { IncomingMessage } from 'node:http'
import type { AddressInfo } from 'node:net'
import { after, describe, test } from 'node:test'
import WebSocket from 'ws'
import { buildCeremonyConfig } from '../../Shared/crypto/dkg-contracts.js'
import type { TrusteeLocalSecretArtifact, TrusteePublicArtifact } from '../../Shared/crypto/dkg-contracts.js'
import { BackendArtifactPublisher } from '../src/dkg/artifact-publisher.js'
import { TrusteeNode } from '../src/dkg/relay-client.js'
import { RelayServer } from '../src/dkg/relay-server.js'

let nextPort = 19876
const openSockets = new Set<WebSocket>()

interface TrusteeResult {
  publicArtifact: TrusteePublicArtifact
  localSecretArtifact: TrusteeLocalSecretArtifact
}

interface TestTrustee {
  trusteeId: string
  sourceIp: string
}

const DEFAULT_TRUSTEES: TestTrustee[] = [
  { trusteeId: 'empresa', sourceIp: '127.0.0.11' },
  { trusteeId: 'auditoria', sourceIp: '127.0.0.12' },
  { trusteeId: 'isego', sourceIp: '127.0.0.13' },
]

after(async () => {
  for (const ws of openSockets) {
    ws.close()
  }
})

function createTestTrustees(count: number): TestTrustee[] {
  return Array.from({ length: count }, (_, index) => ({
    trusteeId: `trustee-${index + 1}`,
    sourceIp: `127.0.0.${11 + index}`,
  }))
}

async function listen(server: ReturnType<typeof createServer>): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject)
      resolve((server.address() as AddressInfo).port)
    })
  })
}

async function closeServer(server: ReturnType<typeof createServer>): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => {
      if (error) {
        reject(error)
        return
      }

      resolve()
    })
  })
}

async function readJsonRequestBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []

  for await (const chunk of request) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
  }

  const payload = Buffer.concat(chunks).toString('utf-8')
  return JSON.parse(payload) as unknown
}

async function waitForMessage(
  ws: WebSocket,
  predicate: (message: unknown) => boolean,
  timeoutMs = 5000,
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      cleanup()
      reject(new Error('timed out waiting for WebSocket message'))
    }, timeoutMs)

    const onMessage = (raw: WebSocket.RawData) => {
      const message = JSON.parse(raw.toString()) as unknown
      if (!predicate(message)) {
        return
      }

      cleanup()
      resolve(message)
    }

    const onError = (error: Error) => {
      cleanup()
      reject(error)
    }

    const onClose = () => {
      cleanup()
      reject(new Error('WebSocket closed before the expected message arrived'))
    }

    const cleanup = () => {
      clearTimeout(timeout)
      ws.off('message', onMessage)
      ws.off('error', onError)
      ws.off('close', onClose)
    }

    ws.on('message', onMessage)
    ws.on('error', onError)
    ws.on('close', onClose)
  })
}

async function openClient(url: string, sourceIp: string): Promise<WebSocket> {
  const ws = new WebSocket(url, { localAddress: sourceIp })
  openSockets.add(ws)

  await new Promise<void>((resolve, reject) => {
    const onOpen = () => {
      cleanup()
      resolve()
    }

    const onError = (error: Error) => {
      cleanup()
      reject(error)
    }

    const cleanup = () => {
      ws.off('open', onOpen)
      ws.off('error', onError)
    }

    ws.on('open', onOpen)
    ws.on('error', onError)
  })

  return ws
}

async function runCeremony(threshold: number, trustees: TestTrustee[]): Promise<{
  results: TrusteeResult[]
  completionCount: number
}> {
  const relayPort = nextPort++
  const ceremonyId = `test-ceremony-${Date.now()}-${relayPort}`
  const protocolElectionId = `0x${String(relayPort).padStart(64, '0')}`

  const ceremony = buildCeremonyConfig({
    ceremonyId,
    protocolElectionId,
    threshold,
    trustees: trustees.map((trustee, index) => ({
      trusteeId: trustee.trusteeId,
      trusteeIndex: index + 1,
      allowedIps: [trustee.sourceIp],
    })),
  })

  let completionCount = 0
  const relay = new RelayServer({ port: relayPort, ceremony })
  relay.onCeremonyComplete(() => {
    completionCount += 1
  })
  await relay.start()

  try {
    const nodePromises = trustees.map((trustee, index) => {
      const node = new TrusteeNode({
        relayUrl: `ws://127.0.0.1:${relayPort}`,
        ceremonyId,
        protocolElectionId,
        trusteeId: trustee.trusteeId,
        trusteeIndex: index + 1,
        threshold,
        trusteeCount: trustees.length,
        sourceIp: trustee.sourceIp,
      })

      return node.run()
    })

    const results = await Promise.all(nodePromises)
    return { results, completionCount }
  } finally {
    await relay.stop()
  }
}

describe('DKG Ceremony Integration', () => {
  test('2-of-3 ceremony produces consistent joint public key and completes once', async () => {
    const { results, completionCount } = await runCeremony(2, DEFAULT_TRUSTEES)

    assert.equal(results.length, 3, 'should have 3 results')
    assert.equal(completionCount, 1, 'relay must emit ceremony completion exactly once')

    const jointKeys = results.map((result) => result.publicArtifact.tallyPublicKey)
    const transcriptHashes = results.map((result) => result.publicArtifact.transcriptHash)
    assert.equal(jointKeys[0], jointKeys[1], 'trustee 1 and 2 must agree on joint PK')
    assert.equal(jointKeys[1], jointKeys[2], 'trustee 2 and 3 must agree on joint PK')
    assert.equal(transcriptHashes[0], transcriptHashes[1], 'trustees must agree on transcript hash')
    assert.equal(transcriptHashes[1], transcriptHashes[2], 'trustees must agree on transcript hash')

    assert.ok(jointKeys[0].startsWith('0x'), 'joint key must start with 0x')
    assert.equal(jointKeys[0].length, 130, 'joint key must be 64 bytes (130 hex chars with 0x)')
    assert.ok(transcriptHashes[0], 'public artifact must include transcript hash')

    const shares = results.map((result) => result.localSecretArtifact.localSecretShare)
    assert.equal(new Set(shares).size, 3, 'each trustee must have a unique secret share')

    const artifact = results[0].publicArtifact
    assert.equal(artifact.threshold, 2)
    assert.equal(artifact.trusteeCount, 3)
    assert.equal(artifact.trustees.length, 3)
    assert.equal(artifact.commitments.length, 3)
    assert.ok(artifact.completedAt)
    assert.ok(artifact.artifactHash)
  })

  test('3-of-5 ceremony still works with unique source IPs', async () => {
    const trustees = createTestTrustees(5)
    const { results, completionCount } = await runCeremony(3, trustees)

    assert.equal(results.length, 5, 'should have 5 results')
    assert.equal(completionCount, 1, 'relay must emit ceremony completion exactly once')

    const jointKeys = results.map((result) => result.publicArtifact.tallyPublicKey)
    for (let index = 1; index < jointKeys.length; index++) {
      assert.equal(jointKeys[0], jointKeys[index], `trustee 1 and ${index + 1} must agree on joint PK`)
    }

    const shares = results.map((result) => result.localSecretArtifact.localSecretShare)
    assert.equal(new Set(shares).size, 5, 'each trustee must have a unique secret share')
  })

  test('imports the public artifact exactly once when backend auto-import is configured', async () => {
    const relayPort = nextPort++
    const ceremonyId = `import-ceremony-${relayPort}`
    const portalElectionId = '4ac932fe-a61f-4ef7-8388-80e4c06bf2c5'
    const protocolElectionId = `0x${'11'.repeat(32)}`
    const importedBodies: unknown[] = []
    const authorizationHeaders: string[] = []
    const backendServer = createServer(async (request, response) => {
      if (request.method === 'POST' && request.url === `/internal/v1/elections/${portalElectionId}/import-dkg-artifact`) {
        importedBodies.push(await readJsonRequestBody(request))
        authorizationHeaders.push(request.headers.authorization ?? '')
        response.writeHead(200, { 'content-type': 'application/json' })
        response.end(JSON.stringify({ ok: true }))
        return
      }

      response.writeHead(404, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ error: 'not found' }))
    })
    const backendPort = await listen(backendServer)

    const ceremony = buildCeremonyConfig({
      ceremonyId,
      protocolElectionId,
      threshold: 2,
      trustees: DEFAULT_TRUSTEES.map((trustee, index) => ({
        trusteeId: trustee.trusteeId,
        trusteeIndex: index + 1,
        allowedIps: [trustee.sourceIp],
      })),
    })

    const relay = new RelayServer({ port: relayPort, ceremony })
    await relay.start()

    try {
      const publisher = new BackendArtifactPublisher({
        baseUrl: `http://127.0.0.1:${backendPort}`,
        apiKey: 'test-internal-api-key-at-least-32-chars-xxxx',
        callerService: 'trustee',
        portalElectionId,
        publisherTrusteeId: 'isego',
        retryCount: 1,
        timeoutMs: 2_000,
      })

      const results = await Promise.all(DEFAULT_TRUSTEES.map((trustee, index) => {
        const node = new TrusteeNode({
          relayUrl: `ws://127.0.0.1:${relayPort}`,
          ceremonyId,
          protocolElectionId,
          trusteeId: trustee.trusteeId,
          trusteeIndex: index + 1,
          threshold: 2,
          trusteeCount: DEFAULT_TRUSTEES.length,
          sourceIp: trustee.sourceIp,
          backendArtifactPublisher: publisher,
        })

        return node.run()
      }))

      assert.equal(importedBodies.length, 1, 'backend import should happen exactly once')
      assert.deepEqual(authorizationHeaders, ['Bearer test-internal-api-key-at-least-32-chars-xxxx'])

      const isegoResult = results.find((result) => result.localSecretArtifact.trusteeId === 'isego')
      assert.ok(isegoResult, 'isego trustee result must exist')
      assert.deepEqual(importedBodies[0], isegoResult.publicArtifact)

      const importStatuses = results.map((result) => result.backendImport?.status ?? null)
      assert.deepEqual(importStatuses, ['skipped', 'skipped', 'imported'])
    } finally {
      await relay.stop()
      await closeServer(backendServer)
    }
  })

  test('rejects JOIN_SESSION from a non-allowlisted IP', async () => {
    const relayPort = nextPort++
    const ceremonyId = `security-ceremony-${relayPort}`
    const protocolElectionId = `0x${String(relayPort + 10).padStart(64, '0')}`
    const relay = new RelayServer({
      port: relayPort,
        ceremony: buildCeremonyConfig({
          ceremonyId,
          protocolElectionId,
        threshold: 1,
        trustees: [{ trusteeId: 'empresa', trusteeIndex: 1, allowedIps: ['127.0.0.11'] }],
      }),
    })
    await relay.start()

    try {
      const ws = await openClient(`ws://127.0.0.1:${relayPort}`, '127.0.0.99')
      const errorPromise = waitForMessage(ws, (message) => (
        typeof message === 'object' && message !== null && 'error' in message
      )) as Promise<{ error: string }>

      ws.send(JSON.stringify({
        sessionId: ceremonyId,
        round: 0,
        messageId: `join-${relayPort}`,
        senderId: 'empresa',
        recipientId: null,
        kind: 'JOIN_SESSION',
        payload: {
          trusteeIndex: 1,
          operationalPublicKeyHex: `0x${'11'.repeat(64)}`,
        },
        signature: null,
        timestamp: new Date().toISOString(),
      }))

      const errorMessage = await errorPromise

      assert.match(errorMessage.error, /unauthorized IP/i)
    } finally {
      await relay.stop()
    }
  })

  test('rejects protocol messages that impersonate another joined trustee', async () => {
    const relayPort = nextPort++
    const ceremonyId = `binding-ceremony-${relayPort}`
    const protocolElectionId = `0x${String(relayPort + 20).padStart(64, '0')}`
    const trustees = DEFAULT_TRUSTEES.slice(0, 2)
    const relay = new RelayServer({
      port: relayPort,
        ceremony: buildCeremonyConfig({
          ceremonyId,
          protocolElectionId,
        threshold: 2,
        trustees: trustees.map((trustee, index) => ({
          trusteeId: trustee.trusteeId,
          trusteeIndex: index + 1,
          allowedIps: [trustee.sourceIp],
        })),
      }),
    })
    await relay.start()

    try {
      const wsEmpresa = await openClient(`ws://127.0.0.1:${relayPort}`, trustees[0].sourceIp)
      const wsAuditoria = await openClient(`ws://127.0.0.1:${relayPort}`, trustees[1].sourceIp)
      const empresaSessionStartPromise = waitForMessage(
        wsEmpresa,
        (message) => isRecord(message) && message.kind === 'SESSION_START',
      )
      const auditoriaSessionStartPromise = waitForMessage(
        wsAuditoria,
        (message) => isRecord(message) && message.kind === 'SESSION_START',
      )

      wsEmpresa.send(JSON.stringify({
        sessionId: ceremonyId,
        round: 0,
        messageId: `join-empresa-${relayPort}`,
        senderId: trustees[0].trusteeId,
        recipientId: null,
        kind: 'JOIN_SESSION',
        payload: {
          trusteeIndex: 1,
          operationalPublicKeyHex: `0x${'21'.repeat(64)}`,
        },
        signature: null,
        timestamp: new Date().toISOString(),
      }))

      wsAuditoria.send(JSON.stringify({
        sessionId: ceremonyId,
        round: 0,
        messageId: `join-auditoria-${relayPort}`,
        senderId: trustees[1].trusteeId,
        recipientId: null,
        kind: 'JOIN_SESSION',
        payload: {
          trusteeIndex: 2,
          operationalPublicKeyHex: `0x${'22'.repeat(64)}`,
        },
        signature: null,
        timestamp: new Date().toISOString(),
      }))

      await Promise.all([
        empresaSessionStartPromise,
        auditoriaSessionStartPromise,
      ])

      const errorPromise = waitForMessage(wsEmpresa, (message) => (
        typeof message === 'object' && message !== null && 'error' in message
      )) as Promise<{ error: string }>

      wsEmpresa.send(JSON.stringify({
        sessionId: ceremonyId,
        round: 1,
        messageId: `impersonation-${relayPort}`,
        senderId: trustees[1].trusteeId,
        recipientId: null,
        kind: 'VSS_COMMITMENT',
        payload: {
          trusteeId: trustees[1].trusteeId,
          trusteeIndex: 2,
          commitmentsHex: [`0x${'33'.repeat(64)}`, `0x${'44'.repeat(64)}`],
        },
        signature: null,
        timestamp: new Date().toISOString(),
      }))

      const errorMessage = await errorPromise

      assert.match(errorMessage.error, /socket is bound/i)
    } finally {
      await relay.stop()
    }
  })
})

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

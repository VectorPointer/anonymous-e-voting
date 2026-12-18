#!/usr/bin/env node
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

function normalizeBackendBaseUrl(rawValue, label = 'BACKEND_BASE_URL') {
  if (typeof rawValue !== 'string' || rawValue.trim().length === 0) {
    throw new Error(`${label} must be a non-empty URL`)
  }
  const trimmed = rawValue.trim()
  let url
  try { url = new URL(trimmed) } catch {
    throw new Error(`${label} must be an absolute URL`)
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`${label} must use http or https`)
  }
  if (url.username || url.password) throw new Error(`${label} must not include credentials`)
  if (url.search || url.hash) throw new Error(`${label} must not include query or fragment components`)
  const pathname = url.pathname.replace(/\/+$/, '')
  if (pathname === '/api' || pathname.endsWith('/api')) {
    throw new Error(`${label} must point to the backend root, not the /api prefix`)
  }
  url.pathname = pathname.length === 0 ? '/' : `${pathname}/`
  return url.toString().replace(/\/+$/, '')
}

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(__dirname, '..')

function parseCsv(value) {
  return value.split(',').map((entry) => entry.trim()).filter(Boolean)
}

function sanitizeName(value) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')
}

function defaultTrusteeIps(count) {
  return Array.from({ length: count }, (_, index) => `172.28.0.${21 + index}`)
}

const outputPath = path.resolve(projectRoot, process.env.COMPOSE_OUTPUT ?? 'docker-compose.yml')
const relayPort = process.env.RELAY_PORT ?? '8080'
const ceremonyId = process.env.CEREMONY_ID ?? 'dkg-ceremony-001'
const protocolElectionId = process.env.PROTOCOL_ELECTION_ID ?? '0x0000000000000000000000000000000000000000000000000000000000000001'
const threshold = Number.parseInt(process.env.THRESHOLD ?? '2', 10)
const trusteeIds = parseCsv(process.env.TRUSTEE_IDS ?? 'empresa,auditoria,isego')
const trusteeIps = process.env.TRUSTEE_IPS ? parseCsv(process.env.TRUSTEE_IPS) : defaultTrusteeIps(trusteeIds.length)
const relayIp = process.env.RELAY_IP ?? '172.28.0.10'
const subnet = process.env.TRUSTEE_NETWORK_SUBNET ?? '172.28.0.0/16'
const rawBackendBaseUrl = process.env.BACKEND_BASE_URL?.trim() ?? ''
const backendBaseUrl = rawBackendBaseUrl ? normalizeBackendBaseUrl(rawBackendBaseUrl) : ''
const internalApiKey = process.env.INTERNAL_API_KEY?.trim() ?? ''
const portalElectionId = process.env.PORTAL_ELECTION_ID?.trim() ?? ''
const backendImportTimeoutMs = process.env.BACKEND_IMPORT_TIMEOUT_MS?.trim() ?? '10000'
const backendImportRetries = process.env.BACKEND_IMPORT_RETRIES?.trim() ?? '5'
const backendImportRetryDelayMs = process.env.BACKEND_IMPORT_RETRY_DELAY_MS?.trim() ?? '2000'
const checkpointPassphrase = process.env.CHECKPOINT_PASSPHRASE?.trim() ?? ''

const defaultBackendImportTrusteeId = trusteeIds.includes('isego') ? 'isego' : trusteeIds[0]
const backendImportTrusteeId = process.env.BACKEND_IMPORT_TRUSTEE_ID?.trim() || defaultBackendImportTrusteeId

if (trusteeIds.length === 0) {
  throw new Error('TRUSTEE_IDS must contain at least one trustee')
}
if (trusteeIps.length !== trusteeIds.length) {
  throw new Error('TRUSTEE_IPS must contain the same number of entries as TRUSTEE_IDS')
}
if (!Number.isInteger(threshold) || threshold < 1 || threshold > trusteeIds.length) {
  throw new Error('THRESHOLD must be a positive integer less than or equal to TRUSTEE_IDS length')
}
if (backendBaseUrl && !trusteeIds.includes(backendImportTrusteeId)) {
  throw new Error('BACKEND_IMPORT_TRUSTEE_ID must match one of TRUSTEE_IDS')
}
if ([backendBaseUrl, internalApiKey, portalElectionId].some((value) => value.length > 0)
  && [backendBaseUrl, internalApiKey, portalElectionId].some((value) => value.length === 0)) {
  throw new Error('BACKEND_BASE_URL, INTERNAL_API_KEY and PORTAL_ELECTION_ID must be configured together')
}

const services = [
  `  relay:`,
  `    build:`,
  `      context: ..`,
  `      dockerfile: Trustees/Dockerfile`,
  `    environment:`,
  `      ROLE: relay`,
  `      RELAY_PORT: "${relayPort}"`,
  `      CEREMONY_ID: "${ceremonyId}"`,
  `      PROTOCOL_ELECTION_ID: "${protocolElectionId}"`,
  `      THRESHOLD: "${threshold}"`,
  `      TRUSTEE_IDS: "${trusteeIds.join(',')}"`,
  `      TRUSTEE_IPS: "${trusteeIps.join(',')}"`,
  `      DATA_DIR: /app/data/relay`,
  `    ports:`,
  `      - "127.0.0.1:${relayPort}:8080"`,
  `    volumes:`,
  `      - relay-data:/app/data`,
  `    healthcheck:`,
  `      test: ["CMD", "node", "--import", "tsx", "src/cli/relay-healthcheck.ts"]`,
  `      interval: 5s`,
  `      timeout: 3s`,
  `      retries: 5`,
  `      start_period: 10s`,
  `    networks:`,
  `      dkg-net:`,
  `        ipv4_address: ${relayIp}`,
]

for (const [index, trusteeId] of trusteeIds.entries()) {
  const safeTrusteeId = sanitizeName(trusteeId)
  const trusteeEnv = [
    `      ROLE: trustee`,
    `      RELAY_URL: "ws://relay:8080"`,
    `      CEREMONY_ID: "${ceremonyId}"`,
    `      PROTOCOL_ELECTION_ID: "${protocolElectionId}"`,
    `      TRUSTEE_ID: "${trusteeId}"`,
    `      TRUSTEE_INDEX: "${index + 1}"`,
    `      THRESHOLD: "${threshold}"`,
    `      TRUSTEE_COUNT: "${trusteeIds.length}"`,
    `      TRUSTEE_SOURCE_IP: "${trusteeIps[index]}"`,
    `      DATA_DIR: "/app/data/${safeTrusteeId}"`,
  ]

  if (checkpointPassphrase) {
    trusteeEnv.push(`      CHECKPOINT_PASSPHRASE: "\${CHECKPOINT_PASSPHRASE}"`)
  }

  if (backendBaseUrl) {
    trusteeEnv.push(
      `      BACKEND_BASE_URL: "${backendBaseUrl}"`,
      `      INTERNAL_API_KEY: "\${INTERNAL_API_KEY}"`,
      `      PORTAL_ELECTION_ID: "${portalElectionId}"`,
      `      BACKEND_IMPORT_TRUSTEE_ID: "${backendImportTrusteeId}"`,
      `      BACKEND_IMPORT_TIMEOUT_MS: "${backendImportTimeoutMs}"`,
      `      BACKEND_IMPORT_RETRIES: "${backendImportRetries}"`,
      `      BACKEND_IMPORT_RETRY_DELAY_MS: "${backendImportRetryDelayMs}"`,
    )
  }

  services.push(
    '',
    `  trustee-${safeTrusteeId}:`,
    `    build:`,
    `      context: ..`,
    `      dockerfile: Trustees/Dockerfile`,
    `    environment:`,
    ...trusteeEnv,
    `    depends_on:`,
    `      relay:`,
    `        condition: service_healthy`,
    `    volumes:`,
    `      - trustee-${safeTrusteeId}-data:/app/data`,
    `    networks:`,
    `      dkg-net:`,
    `        ipv4_address: ${trusteeIps[index]}`,
  )
}

const volumes = [
  `  relay-data:`,
  ...trusteeIds.map((trusteeId) => `  trustee-${sanitizeName(trusteeId)}-data:`),
]

const compose = [
  '# Generated by Trustees/scripts/render-compose.mjs',
  'services:',
  ...services,
  '',
  'volumes:',
  ...volumes,
  '',
  'networks:',
  '  dkg-net:',
  '    driver: bridge',
  '    ipam:',
  '      config:',
  `        - subnet: ${subnet}`,
  '',
].join('\n')

mkdirSync(path.dirname(outputPath), { recursive: true })
writeFileSync(outputPath, compose)
console.log(`Generated ${path.relative(projectRoot, outputPath)}`)

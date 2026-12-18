import { z } from 'zod'
import 'dotenv/config'

const envSchema = z.object({
  // Database
  DATABASE_URL: z.string().url(),
  POSTGRES_USER: z.string().default('isego'),
  POSTGRES_PASSWORD: z.string().default('isego_dev_password'),
  POSTGRES_DB: z.string().default('isego'),

  // Server
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().default(3000),
  PUBLIC_BASE_URL: z.string().url().optional(),
  INTERNAL_PUBLIC_BASE_URL: z.string().url().optional(),
  ARTIFACTS_DIR: z.string().optional(),
  CA_BASE_URL: z.string().url().default('http://localhost:4000'),
  CA_PUBLIC_URL: z.string().url().optional(),
  RELAYER_BASE_URL: z.string().url().default('http://localhost:4001'),
  RELAYER_PUBLIC_URL: z.string().url().default('http://localhost:4001'),
  CHAIN_ID: z.string().default('1337'),
  VERIFIER_CONTRACT_ADDRESS: z.string().optional(),
  ELECTION_CONTRACT_ADDRESS: z.string().optional(),
  BESU_RPC_URL: z.string().url().default('http://127.10.0.1:8545'),
  BESU_PUBLIC_RPC_URL: z.string().url().optional(),
  CENSUS_MAX_SIZE_BYTES: z.coerce.number().int().min(1).default(10 * 1024 * 1024),

  // JWT
  JWT_SECRET: z.string().min(16),
  JWT_REFRESH_SECRET: z.string().min(16),
  JWT_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_IN: z.string().default('7d'),
  JWT_ISSUER: z.string().default('isego-backend'),
  JWT_AUDIENCE: z.string().default('isego-portal'),

  // CA admin orchestration authorization
  CA_UPLOAD_JWT_SECRET: z.string().min(16),
  CA_UPLOAD_JWT_EXPIRES_IN: z.string().default('5m'),
  CA_UPLOAD_JWT_ISSUER: z.string().default('isego-backend'),
  CA_UPLOAD_JWT_AUDIENCE: z.string().default('isego-ca'),

  // CORS
  CORS_ORIGIN: z.string().default('http://localhost:5173'),

  // Reverse proxy — number of trusted L7 proxy hops in front of this server.
  // 0 = no proxy (use socket peer IP directly). 1 = one TLS-terminating proxy.
  // Required for correct rate-limiting and IP logging behind Caddy/Nginx.
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(1),

  // Service-to-service authentication for all internal endpoints
  INTERNAL_API_KEY: z.string().min(32),

  // Public bundle signing (optional but recommended)
  BUNDLE_SIGNING_PRIVATE_KEY: z.string().optional(),

  // CA snapshot signature verification (PEM public key, optional in dev,
  // REQUIRED in production — freeze will hard-fail when unset if the env
  // explicitly demands it via CA_SIGNATURE_VERIFICATION=strict).
  CA_SIGNING_PUBLIC_KEY: z.string().optional(),
  CA_SIGNATURE_VERIFICATION: z.enum(['strict', 'lenient']).default('lenient'),
})

function loadEnv() {
  const parsed = envSchema.safeParse(process.env)
  if (!parsed.success) {
    console.error('Invalid environment variables:')
    for (const issue of parsed.error.issues) {
      console.error(`  ${issue.path.join('.')}: ${issue.message}`)
    }
    process.exit(1)
  }
  return parsed.data
}

export const env = loadEnv()

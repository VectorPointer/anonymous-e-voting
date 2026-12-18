import type { JobLogStream } from '../../db/schema/index.js'
import { jobRepository } from './job-repository.js'
import type { JobLogHandler } from './types.js'

const SECRET_PATTERNS: RegExp[] = [
  /0x[0-9a-fA-F]{64}/g,              // raw private keys / hashes passed as PK
  /(DEPLOYER_PRIVATE_KEY|RELAYER_PRIVATE_KEY|JWT_SECRET|INTERNAL_API_KEY|CHECKPOINT_PASSPHRASE|BUNDLE_SIGNING_PRIVATE_KEY|CA_SIGNING_KEY|RELAYER_RECEIPT_SIGNING_KEY|CA_UPLOAD_JWT_SECRET|JWT_REFRESH_SECRET)\s*[:=]\s*\S+/g,
  /Bearer\s+[A-Za-z0-9._~+/=-]+/g,
  /Authorization:\s*\S+/gi,
]

export function redact(chunk: string): string {
  let out = chunk
  for (const re of SECRET_PATTERNS) {
    out = out.replace(re, '[REDACTED]')
  }
  return out
}

/**
 * Persisting log sink. Streams chunks line-by-line to the jobs_log table
 * with a monotonic per-job sequence. Secret patterns are redacted before
 * hitting durable storage.
 */
export class DbLogSink implements JobLogHandler {
  private seq: number
  constructor(private readonly jobId: string, startSeq: number) {
    this.seq = startSeq
  }

  static async create(jobId: string): Promise<DbLogSink> {
    const next = await jobRepository.nextLogSeq(jobId)
    return new DbLogSink(jobId, next)
  }

  async onLog(stream: JobLogStream, chunk: string): Promise<void> {
    const safe = redact(chunk)
    await jobRepository.appendLog({
      jobId: this.jobId,
      seq: this.seq++,
      stream,
      chunk: safe,
    })
  }

  async meta(message: string): Promise<void> {
    await this.onLog('meta', message)
  }
}

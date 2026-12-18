import { createHmac } from 'node:crypto'
import { stableStringify } from '../../../../Shared/crypto/canonical-json.js'
import { InvalidPayloadError, InvalidReceiptError } from '../domain/errors.js'
import type { RelayerVoteAcceptance } from '../types/votePacket.js'

export interface ReceiptSignatureEnvelope {
  algorithm: 'HMAC-SHA256'
  value: string
}

/**
 * Auditable acceptance receipt returned to the voter client. The
 * `signature` envelope is mandatory. The signature covers a canonical JSON encoding
 * of the acceptance body so an auditor can re-derive it from the
 * public response without relying on string-level whitespace.
 */
export interface SignedRelayerVoteAcceptance extends RelayerVoteAcceptance {
  signature: ReceiptSignatureEnvelope
}

export interface ReceiptInput {
  receiptId: string
  portalElectionId: string
  nullifier: string
  acceptedAt?: string
  txHash?: string | null
}

export class ReceiptService {
  constructor(private readonly signingKey: string) {}

  build(input: ReceiptInput): SignedRelayerVoteAcceptance {
    const acceptedAt = input.acceptedAt ?? new Date().toISOString()
    const acceptance: RelayerVoteAcceptance = {
      receiptId: input.receiptId,
      txHash: input.txHash ?? null,
      acceptedAt,
      portalElectionId: input.portalElectionId,
      nullifier: input.nullifier,
      signature: this.sign({
        receiptId: input.receiptId,
        acceptedAt,
        portalElectionId: input.portalElectionId,
        nullifier: input.nullifier,
      }),
    }

    return acceptance
  }

  verify(rawPayload: unknown): SignedRelayerVoteAcceptance {
    if (!rawPayload || typeof rawPayload !== 'object' || Array.isArray(rawPayload)) {
      throw new InvalidPayloadError('Signed vote receipt must be an object')
    }

    const record = rawPayload as Record<string, unknown>
    if (typeof record.receiptId !== 'string' || record.receiptId.trim().length === 0) {
      throw new InvalidPayloadError('Signed vote receipt.receiptId must be a non-empty string')
    }
    if (record.txHash !== null && typeof record.txHash !== 'string') {
      throw new InvalidPayloadError('Signed vote receipt.txHash must be a string or null')
    }
    if (typeof record.acceptedAt !== 'string' || Number.isNaN(Date.parse(record.acceptedAt))) {
      throw new InvalidPayloadError('Signed vote receipt.acceptedAt must be an ISO-8601 timestamp')
    }
    if (typeof record.portalElectionId !== 'string' || record.portalElectionId.trim().length === 0) {
      throw new InvalidPayloadError('Signed vote receipt.portalElectionId must be a non-empty string')
    }
    if (typeof record.nullifier !== 'string' || record.nullifier.trim().length === 0) {
      throw new InvalidPayloadError('Signed vote receipt.nullifier must be a non-empty string')
    }
    if (!record.signature || typeof record.signature !== 'object' || Array.isArray(record.signature)) {
      throw new InvalidPayloadError('Signed vote receipt.signature must be an object')
    }

    const signature = record.signature as Record<string, unknown>
    if (signature.algorithm !== 'HMAC-SHA256' || typeof signature.value !== 'string') {
      throw new InvalidPayloadError('Signed vote receipt.signature has an unsupported shape')
    }

    const acceptance: SignedRelayerVoteAcceptance = {
      receiptId: record.receiptId,
      txHash: typeof record.txHash === 'string' ? record.txHash : null,
      acceptedAt: record.acceptedAt,
      portalElectionId: record.portalElectionId,
      nullifier: record.nullifier,
      signature: {
        algorithm: 'HMAC-SHA256',
        value: signature.value,
      },
    }

    const expected = this.sign({
      receiptId: acceptance.receiptId,
      acceptedAt: acceptance.acceptedAt,
      portalElectionId: acceptance.portalElectionId,
      nullifier: acceptance.nullifier,
    })
    if (expected.value !== acceptance.signature.value) {
      throw new InvalidReceiptError('Signed vote receipt is not valid for this relayer')
    }

    return acceptance
  }

  private sign(input: ReceiptInput): ReceiptSignatureEnvelope {
    const canonical = stableStringify({
      receiptId: input.receiptId,
      acceptedAt: input.acceptedAt,
      portalElectionId: input.portalElectionId,
      nullifier: input.nullifier,
    })
    const mac = createHmac('sha256', this.signingKey).update(canonical).digest('hex')
    return {
      algorithm: 'HMAC-SHA256',
      value: `0x${mac}`,
    }
  }
}

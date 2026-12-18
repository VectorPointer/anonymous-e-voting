/**
 * Domain-level errors. Each carries an HTTP status hint and a stable
 * error code so the frontend can branch on machine-readable reasons.
 */

export type RelayerErrorCode =
  | 'INVALID_PAYLOAD'
  | 'INVALID_RECEIPT'
  | 'VERIFICATION_FAILED'
  | 'CRYPTO_CORE_UNAVAILABLE'
  | 'BLOCKCHAIN_REJECTED'
  | 'BLOCKCHAIN_UNAVAILABLE'
  | 'VOTE_STATUS_NOT_FOUND'
  | 'CONFIGURATION_MISSING'
  | 'INTERNAL_ERROR'

export class RelayerError extends Error {
  constructor(
    public readonly code: RelayerErrorCode,
    public readonly httpStatus: number,
    public readonly publicMessage: string,
  ) {
    super(publicMessage)
    this.name = 'RelayerError'
  }
}

export class InvalidPayloadError extends RelayerError {
  constructor(message: string) {
    super('INVALID_PAYLOAD', 400, message)
  }
}

export class VerificationError extends RelayerError {
  constructor(message: string) {
    super('VERIFICATION_FAILED', 422, message)
  }
}

export class InvalidReceiptError extends RelayerError {
  constructor(message: string) {
    super('INVALID_RECEIPT', 403, message)
  }
}

export class BlockchainRejectedError extends RelayerError {
  constructor(message: string) {
    super('BLOCKCHAIN_REJECTED', 502, message)
  }
}

export class BlockchainUnavailableError extends RelayerError {
  constructor(message: string) {
    super('BLOCKCHAIN_UNAVAILABLE', 503, message)
  }
}

export class VoteStatusNotFoundError extends RelayerError {
  constructor(message: string) {
    super('VOTE_STATUS_NOT_FOUND', 404, message)
  }
}

export class CryptoCoreUnavailableError extends RelayerError {
  constructor(message: string) {
    super('CRYPTO_CORE_UNAVAILABLE', 503, message)
  }
}

export class ConfigurationMissingError extends RelayerError {
  constructor(message: string) {
    super('CONFIGURATION_MISSING', 503, message)
  }
}

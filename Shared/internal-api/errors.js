export const InternalErrorCode = {
  ELECTION_NOT_FOUND:   'ELECTION_NOT_FOUND',
  ELECTION_NOT_READY:   'ELECTION_NOT_READY',
  UNAUTHORIZED:         'UNAUTHORIZED',
  VALIDATION_ERROR:     'VALIDATION_ERROR',
  IDEMPOTENCY_CONFLICT: 'IDEMPOTENCY_CONFLICT',
  UPSTREAM_UNAVAILABLE: 'UPSTREAM_UNAVAILABLE',
  CHAIN_NOT_FOUND:      'CHAIN_NOT_FOUND',
  CHAIN_HAS_ACTIVE_WORK:'CHAIN_HAS_ACTIVE_WORK',
}

export class InternalApiError extends Error {
  constructor(statusCode, code, message, traceId) {
    super(message)
    this.name = 'InternalApiError'
    this.statusCode = statusCode
    this.code = code
    this.traceId = traceId
  }
}

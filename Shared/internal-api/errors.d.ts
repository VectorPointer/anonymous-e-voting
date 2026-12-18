export declare const InternalErrorCode: {
  readonly ELECTION_NOT_FOUND:   'ELECTION_NOT_FOUND'
  readonly ELECTION_NOT_READY:   'ELECTION_NOT_READY'
  readonly UNAUTHORIZED:         'UNAUTHORIZED'
  readonly VALIDATION_ERROR:     'VALIDATION_ERROR'
  readonly IDEMPOTENCY_CONFLICT: 'IDEMPOTENCY_CONFLICT'
  readonly UPSTREAM_UNAVAILABLE: 'UPSTREAM_UNAVAILABLE'
  readonly CHAIN_NOT_FOUND:      'CHAIN_NOT_FOUND'
  readonly CHAIN_HAS_ACTIVE_WORK:'CHAIN_HAS_ACTIVE_WORK'
}

export type InternalErrorCode = typeof InternalErrorCode[keyof typeof InternalErrorCode]

export declare class InternalApiError extends Error {
  readonly statusCode: number
  readonly code: string
  readonly traceId: string | undefined
  constructor(statusCode: number, code: string, message: string, traceId?: string)
}

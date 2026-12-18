/**
 * Router-specific error hierarchy. Keeping these distinct from generic
 * `Error` lets HTTP controllers translate them into stable status codes
 * without sprinkling ad-hoc `try/catch` everywhere.
 */
export class RouterError extends Error {
  readonly code: string
  readonly httpStatus: number
  readonly publicMessage: string

  constructor(code: string, publicMessage: string, httpStatus: number) {
    super(publicMessage)
    this.name = 'RouterError'
    this.code = code
    this.publicMessage = publicMessage
    this.httpStatus = httpStatus
  }
}

export class ConfigurationMissingError extends RouterError {
  constructor(message: string) {
    super('CONFIGURATION_MISSING', message, 500)
    this.name = 'ConfigurationMissingError'
  }
}

export class CeremonyNotFoundError extends RouterError {
  constructor(sessionId: string) {
    super('CEREMONY_NOT_FOUND', `Ceremony ${sessionId} does not exist`, 404)
    this.name = 'CeremonyNotFoundError'
  }
}

export class CeremonyConflictError extends RouterError {
  constructor(message: string) {
    super('CEREMONY_CONFLICT', message, 409)
    this.name = 'CeremonyConflictError'
  }
}

export class InvalidRequestError extends RouterError {
  constructor(message: string) {
    super('INVALID_REQUEST', message, 400)
    this.name = 'InvalidRequestError'
  }
}

export class UpstreamUnavailableError extends RouterError {
  constructor(message: string) {
    super('UPSTREAM_UNAVAILABLE', message, 503)
    this.name = 'UpstreamUnavailableError'
  }
}

export class ProtocolViolationError extends RouterError {
  constructor(message: string) {
    super('PROTOCOL_VIOLATION', message, 400)
    this.name = 'ProtocolViolationError'
  }
}

export class UnauthorizedError extends RouterError {
  constructor(message = 'unauthorized') {
    super('UNAUTHORIZED', message, 401)
    this.name = 'UnauthorizedError'
  }
}

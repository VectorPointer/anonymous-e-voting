import { RelayerError } from '../domain/errors.js'

export function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function toPublicErrorMessage(error: unknown): string {
  if (error instanceof RelayerError) {
    return error.publicMessage
  }

  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message.trim()
  }

  return String(error)
}

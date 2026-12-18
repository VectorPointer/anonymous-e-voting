/**
 * Minimal logger interface so domain code depends on an abstraction,
 * not on `console`. Infrastructure bootstrap chooses the implementation.
 */
export interface Logger {
  info(message: string, extra?: Record<string, unknown>): void
  warn(message: string, extra?: Record<string, unknown>): void
  error(message: string, extra?: Record<string, unknown>): void
}

function format(prefix: string, message: string, extra?: Record<string, unknown>): string {
  if (!extra) return `${prefix} ${message}`
  return `${prefix} ${message} ${JSON.stringify(extra)}`
}

export function createConsoleLogger(tag: string): Logger {
  const prefix = `[${tag}]`
  return {
    info(message, extra) { console.log(format(prefix, message, extra)) },
    warn(message, extra) { console.warn(format(prefix, message, extra)) },
    error(message, extra) { console.error(format(prefix, message, extra)) },
  }
}

// Two output modes per P02: human (text on stderr/stdout) and JSON (one
// object per line). All commands route through this single port.

export interface Logger {
  info(message: string): void
  ok(message: string): void
  warn(message: string): void
  error(message: string): void
  json(payload: unknown): void
  isJson(): boolean
}

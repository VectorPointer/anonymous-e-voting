import type { Logger } from '../ports/logger.ts'

export interface LoggerOptions { json?: boolean }

export function createStdioLogger(opts: LoggerOptions = {}): Logger {
  const json = Boolean(opts.json)
  const writeTagged = (level: 'INFO' | 'OK' | 'WARN' | 'ERROR', msg: string) => {
    const stream = level === 'WARN' || level === 'ERROR' ? process.stderr : process.stdout
    if (json) stream.write(JSON.stringify({ level, message: msg }) + '\n')
    else stream.write(`[${level}] ${msg}\n`)
  }
  return {
    info(m) { writeTagged('INFO', m) },
    ok(m)   { writeTagged('OK', m) },
    warn(m) { writeTagged('WARN', m) },
    error(m){ writeTagged('ERROR', m) },
    json(p) { process.stdout.write(JSON.stringify(p) + '\n') },
    isJson() { return json },
  }
}

// Minimal logging helpers. No deps. Honors --json by emitting structured lines.

export const STREAM = {
  out: process.stdout,
  err: process.stderr,
}

let jsonMode = false

export function setJsonMode(enabled) {
  jsonMode = Boolean(enabled)
}

export function isJsonMode() {
  return jsonMode
}

function plain(level, message) {
  const stream = level === 'ERROR' || level === 'WARN' ? STREAM.err : STREAM.out
  stream.write(`[${level}] ${message}\n`)
}

function structured(level, message, extra) {
  const stream = level === 'ERROR' || level === 'WARN' ? STREAM.err : STREAM.out
  stream.write(JSON.stringify({ level, message, ...(extra ?? {}) }) + '\n')
}

export function info(message, extra) {
  if (jsonMode) structured('INFO', message, extra)
  else plain('INFO', message)
}

export function ok(message, extra) {
  if (jsonMode) structured('OK', message, extra)
  else plain('OK', message)
}

export function warn(message, extra) {
  if (jsonMode) structured('WARN', message, extra)
  else plain('WARN', message)
}

export function error(message, extra) {
  if (jsonMode) structured('ERROR', message, extra)
  else plain('ERROR', message)
}

export function plan(title, lines) {
  if (jsonMode) {
    structured('PLAN', title, { steps: lines })
    return
  }
  STREAM.out.write(`\n=== Plan: ${title} ===\n`)
  for (const line of lines) STREAM.out.write(`  - ${line}\n`)
  STREAM.out.write('\n')
}

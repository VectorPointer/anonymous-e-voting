// Tiny .env parser/serializer. Strict: KEY=VALUE per line, # comments, blank lines.
// No interpolation, no multiline. Quoted values get unwrapped.

import { readFileSync } from 'node:fs'

export function parseEnv(text) {
  const out = {}
  const lines = text.split(/\r?\n/)
  let lineNo = 0
  for (const raw of lines) {
    lineNo += 1
    const line = raw.trim()
    if (line === '' || line.startsWith('#')) continue
    const eq = line.indexOf('=')
    if (eq < 0) {
      throw new Error(`Invalid env line ${lineNo}: missing '=' (got: ${line})`)
    }
    const key = line.slice(0, eq).trim()
    let value = line.slice(eq + 1).trim()
    if (!/^[A-Z_][A-Z0-9_]*$/.test(key)) {
      throw new Error(`Invalid env key at line ${lineNo}: ${key}`)
    }
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
    }
    out[key] = value
  }
  return out
}

export function readEnvFile(filePath) {
  const text = readFileSync(filePath, 'utf8')
  return parseEnv(text)
}

export function serializeEnv(obj, { header } = {}) {
  const lines = []
  if (header) {
    for (const h of header.split('\n')) lines.push(`# ${h}`)
    lines.push('')
  }
  const keys = Object.keys(obj).sort()
  for (const k of keys) {
    const v = obj[k]
    if (v == null || v === '') {
      lines.push(`${k}=`)
      continue
    }
    const needsQuote = /\s|#/.test(String(v))
    lines.push(`${k}=${needsQuote ? `"${v}"` : v}`)
  }
  return lines.join('\n') + '\n'
}

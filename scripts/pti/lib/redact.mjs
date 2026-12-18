// Centralized secret redaction. Used by config diff and audit show.

const SECRET_PATTERNS = [
  /KEY$/i,
  /SECRET$/i,
  /TOKEN$/i,
  /PASSWORD$/i,
  /MNEMONIC$/i,
  /^DATABASE_URL$/i,
  /PRIVATE_KEY/i,
  /PASSPHRASE/i,
]

export function isSecretKey(name) {
  return SECRET_PATTERNS.some((re) => re.test(name))
}

export function redactValue(name, value) {
  if (!isSecretKey(name)) return value
  if (value == null || value === '') return value
  return '<redacted>'
}

export function redactObject(obj) {
  const out = {}
  for (const [k, v] of Object.entries(obj)) {
    out[k] = redactValue(k, v)
  }
  return out
}

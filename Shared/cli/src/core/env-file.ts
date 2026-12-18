// Pure parser for KEY=VALUE files. No I/O — caller passes the text. Empty
// lines and `#` comments are ignored. Single/double-quoted values are
// unquoted. No interpolation, no command substitution: this is intentional.

export type EnvMap = Readonly<Record<string, string>>

const LINE_RE = /^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/

export function parseEnvFile(text: string): EnvMap {
  const out: Record<string, string> = {}
  for (const raw of text.split(/\r?\n/)) {
    if (!raw || raw.trim().startsWith('#')) continue
    const m = LINE_RE.exec(raw)
    if (!m) continue
    let v = m[2] ?? ''
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1)
    }
    out[m[1]!] = v
  }
  return Object.freeze(out)
}

export function envValue(env: EnvMap, key: string): string {
  const v = env[key]
  if (v === undefined || v === '') {
    throw new Error(`config missing required key: ${key}`)
  }
  return v
}

export function envValueOr(env: EnvMap, key: string, fallback: string): string {
  return env[key] ?? fallback
}

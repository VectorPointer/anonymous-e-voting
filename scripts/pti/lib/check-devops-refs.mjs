#!/usr/bin/env node
// Static check: fail if any source file references the legacy DevOps/ path
// prefix for Ceremonies or Blockchain-VPN. Real paths are Ceremonies/ and
// Blockchain/Blockchain-VPN/. Run as part of CI or pre-commit.
//
// Usage: node scripts/pti/lib/check-devops-refs.mjs [--strict]
//
// Exit codes: 0 = clean, 1 = violations found.

import { readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..')

// Patterns that must not appear in new source files.
const BANNED = [
  /DevOps\/Ceremonies/,
  /DevOps\/Blockchain-VPN/,
  /DevOps\/Blockchain/,
]

// Directories to scan (relative to repo root).
const SCAN_DIRS = [
  'scripts/pti',
  'Shared/cli/src',
  'docs',
]

// File extensions to check.
const EXTENSIONS = new Set(['.ts', '.mjs', '.js', '.md', '.sh'])

// Files / dirs to skip (e.g. the check script itself, legacy scripts P23 owns).
const SKIP_PATHS = new Set([
  'scripts/pti/lib/check-devops-refs.mjs',
])

const strict = process.argv.includes('--strict')
const violations = []

function scan(dir) {
  let entries
  try { entries = readdirSync(dir) } catch { return }
  for (const entry of entries) {
    const full = path.join(dir, entry)
    const rel  = path.relative(REPO_ROOT, full)
    if (SKIP_PATHS.has(rel)) continue
    let stat
    try { stat = statSync(full) } catch { continue }
    if (stat.isDirectory()) { scan(full); continue }
    if (!EXTENSIONS.has(path.extname(entry))) continue
    let text
    try { text = readFileSync(full, 'utf8') } catch { continue }
    const lines = text.split('\n')
    for (let i = 0; i < lines.length; i++) {
      for (const pat of BANNED) {
        if (pat.test(lines[i])) {
          violations.push({ file: rel, line: i + 1, text: lines[i].trim() })
        }
      }
    }
  }
}

for (const d of SCAN_DIRS) {
  scan(path.join(REPO_ROOT, d))
}

if (violations.length === 0) {
  process.stdout.write('check-devops-refs: OK — no legacy DevOps/ path references found\n')
  process.exit(0)
}

process.stderr.write(`check-devops-refs: FAIL — ${violations.length} legacy DevOps/ reference(s) found:\n\n`)
for (const v of violations) {
  process.stderr.write(`  ${v.file}:${v.line}: ${v.text}\n`)
}
process.stderr.write('\nThese paths do not exist. Use Ceremonies/ and Blockchain/Blockchain-VPN/ instead.\n')
process.exit(1)

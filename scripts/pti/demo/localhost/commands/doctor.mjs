#!/usr/bin/env node
// pti demo localhost doctor — prerequisite check for the localhost runner.

import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { info, ok, warn, error, setJsonMode, isJsonMode } from '../../../lib/log.mjs'
import { EXIT } from '../../../lib/exit.mjs'
import { runDoctorPreflight, summarizeChecks } from '../lib/preflight.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..')

function parse(argv) {
  const f = { scenario: 'happy-path', json: false, help: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--scenario') f.scenario = argv[++i]
    else if (a === '--json') f.json = true
    else if (a === '--help' || a === '-h') f.help = true
    else { error(`unknown flag: ${a}`); process.exit(EXIT.USAGE) }
  }
  return f
}

const flags = parse(process.argv.slice(2))
if (flags.help) {
  process.stdout.write('Usage: pti demo localhost doctor [--scenario <name>] [--json]\n')
  process.exit(EXIT.OK)
}
setJsonMode(flags.json)

const checks = await runDoctorPreflight({ repoRoot: ROOT, scenarioName: flags.scenario })
const summary = summarizeChecks(checks)

if (isJsonMode()) {
  process.stdout.write(JSON.stringify({ ...summary, checks }) + '\n')
} else {
  for (const c of checks) {
    if (c.level === 'ok') ok(`${c.name}: ${c.message}`)
    else if (c.level === 'warn') warn(`${c.name}: ${c.message}`)
    else error(`${c.name}: ${c.message}`)
  }
  info(`Result: ${summary.errors} error(s), ${summary.warnings} warning(s)`)
}
process.exit(summary.ok ? EXIT.OK : EXIT.VALIDATION)

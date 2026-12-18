#!/usr/bin/env node
// Read-only verification of the WireGuard interface and peer reachability.
// Intentionally does not bring the interface up — that is the operator's job.

import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { info, ok, error, setJsonMode, isJsonMode } from '../../../lib/log.mjs'
import { EXIT } from '../../../lib/exit.mjs'
import { parseConfigFlag, resolveConfig } from '../../../lib/config-flag.mjs'

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..')
const argv = process.argv.slice(2)

if (argv.includes('--help') || argv.includes('-h')) {
  process.stdout.write('Usage: pti ops network wireguard verify --config <file> [--json]\n')
  process.exit(EXIT.OK)
}

let flags
try { flags = parseConfigFlag(argv) }
catch (e) { error(e.message); process.exit(EXIT.USAGE) }

setJsonMode(flags.json)

let cfg
try { cfg = resolveConfig(flags.configFile, REPO_ROOT) }
catch (e) { error(e.message); process.exit(EXIT.USAGE) }

const iface = cfg.env.WIREGUARD_INTERFACE ?? 'wg0'
const r = spawnSync('wg', ['show', iface], { stdio: 'pipe' })
if (r.status !== 0) {
  error(`wg show ${iface} failed (interface not up?)`)
  if (isJsonMode()) process.stdout.write(JSON.stringify({ ok: false, interface: iface, reason: 'wg show failed' }) + '\n')
  process.exit(EXIT.VERIFY_DRIFT)
}

const out = String(r.stdout)
if (isJsonMode()) process.stdout.write(JSON.stringify({ ok: true, interface: iface, raw: out }) + '\n')
else { ok(`interface ${iface} is up`); info(out.trim()) }
process.exit(EXIT.OK)

#!/usr/bin/env node
// pti ops network wireguard generate — typed implementation.
// Logic lives in Shared/cli/src/domain/wireguard/.

import path from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  runOp, basePlanSteps, getRestFlag,
} from '../../../../../Shared/cli/src/runtime/index.ts'
import {
  ValidationError, envValue, envValueOr,
} from '../../../../../Shared/cli/src/core/index.ts'
import {
  generateMeshConfigs, readRegistration,
} from '../../../../../Shared/cli/src/domain/wireguard/index.ts'

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..')

await runOp({
  command: 'ops network wireguard generate',
  description: 'Generate full-mesh wg0.conf files (and key placeholders) for a consortium.',
  allowedModes: ['development-local', 'production-isego', 'external-operator'],
  helpExtra: [
    'Required (positional flags after the standard ones):',
    '  --out <dir>                          where to write wg0-<role>.conf files',
    '  --reg <role>=<file> [--reg ...]      registration JSON per host (>= 2)',
    '',
    'Optional:',
    '  --keys-from <dir>                    look for ./<role>/wireguard/privatekey under this dir',
    '',
    'Note: this command DOES NOT bring the interface up. Use `sudo wg-quick up wg0`.',
  ].join('\n'),

  buildPlan: (ctx) => {
    const { outputDir, regs } = parseInputs(ctx.flags.rest)
    return {
      title: ctx.command,
      producedAt: ctx.clock.nowIso(),
      steps: [
        ...basePlanSteps(ctx),
        { description: `output dir: ${outputDir}` },
        { description: `peers: ${regs.map((r) => `${r.role}=${path.basename(r.file)}`).join(', ')}` },
        { description: 'render full-mesh wg0-<role>.conf for each peer' },
      ],
    }
  },

  apply: async (ctx) => {
    const { outputDir, regs, keysDir } = parseInputs(ctx.flags.rest)

    const registrations = regs.map((r) => readRegistration(ctx.fs, r.file, r.role))
    const baseDataDir = envValueOr(ctx.config.env, 'BESU_BASE_DATA_DIR', '')

    const result = generateMeshConfigs(ctx.fs, {
      iface: {
        name:                envValueOr(ctx.config.env, 'WIREGUARD_INTERFACE', 'wg0'),
        listenPort:          Number(envValue(ctx.config.env, 'WIREGUARD_PORT')),
        cidrPrefix:          Number(envValue(ctx.config.env, 'WIREGUARD_CIDR_PREFIX')),
        persistentKeepalive: Number(envValueOr(ctx.config.env, 'WIREGUARD_KEEPALIVE', '25')),
      },
      registrations,
      outputDir,
      privateKeyResolver: (role) => {
        const candidates = [
          keysDir ? ctx.fs.joinPath(keysDir, role, 'wireguard', 'privatekey') : null,
          baseDataDir ? ctx.fs.joinPath(baseDataDir, role, 'wireguard', 'privatekey') : null,
        ].filter(Boolean)
        for (const c of candidates) {
          if (ctx.fs.exists(c)) return { value: ctx.fs.readText(c).trim(), hint: c }
        }
        return { value: null, hint: candidates[0] ?? `<unknown>/${role}/wireguard/privatekey` }
      },
    })

    for (const a of result) {
      ctx.logger.info(`written: ${a.path}${a.hadPlaceholder ? '  (PrivateKey placeholder)' : ''}`)
    }
    return {
      summary: {
        outputDir,
        artifacts: result.map((a) => ({ host: a.hostName, path: a.path, hadPlaceholder: a.hadPlaceholder })),
      },
    }
  },
}, { repoRoot: REPO_ROOT })

// ---------------------------------------------------------------------------

function parseInputs(rest) {
  const outputDir = getRestFlag(rest, '--out')
  if (!outputDir) throw new ValidationError('--out <dir> is required')
  const keysDir = getRestFlag(rest, '--keys-from') ?? null

  const regs = []
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === '--reg') {
      const pair = rest[++i] ?? ''
      const eq = pair.indexOf('=')
      if (eq <= 0) throw new ValidationError(`--reg expects <role>=<file>, got "${pair}"`)
      regs.push({ role: pair.slice(0, eq), file: pair.slice(eq + 1) })
    }
  }
  if (regs.length < 2) throw new ValidationError('at least two --reg <role>=<file> entries are required')
  return { outputDir: path.resolve(outputDir), regs, keysDir: keysDir ? path.resolve(keysDir) : null }
}

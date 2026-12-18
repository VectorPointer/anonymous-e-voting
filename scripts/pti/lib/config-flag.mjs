import path from 'node:path'
import { existsSync } from 'node:fs'

import { readEnvFile } from './env-file.mjs'

export function parseConfigFlag(argv) {
  const flags = { configFile: null, json: false }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--config') flags.configFile = argv[++i]
    else if (arg === '--json') flags.json = true
    else if (arg === '--help' || arg === '-h') continue
    else throw new Error(`unknown flag: ${arg}`)
  }
  if (!flags.configFile) throw new Error('--config <file> is required')
  return flags
}

export function resolveConfig(configFile, repoRoot) {
  const configPath = path.isAbsolute(configFile) ? configFile : path.resolve(repoRoot, configFile)
  if (!existsSync(configPath)) throw new Error(`config file not found: ${configPath}`)
  return { path: configPath, env: readEnvFile(configPath) }
}

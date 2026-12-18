// Resolves and loads a --config file into a frozen EnvMap. Pure of
// node:fs through the FileSystem port.

import path from 'node:path'
import type { FileSystem } from '../ports/fs.ts'
import { parseEnvFile, type EnvMap } from '../core/env-file.ts'
import { UsageError, ValidationError } from '../core/errors.ts'

export interface LoadedConfig {
  readonly path: string
  readonly env: EnvMap
}

export function loadConfig(fs: FileSystem, configFile: string | null, repoRoot: string): LoadedConfig {
  if (!configFile) throw new UsageError('--config <file> is required')
  const abs = path.isAbsolute(configFile) ? configFile : path.resolve(repoRoot, configFile)
  if (!fs.exists(abs)) throw new ValidationError(`config file not found: ${abs}`)
  return { path: abs, env: parseEnvFile(fs.readText(abs)) }
}

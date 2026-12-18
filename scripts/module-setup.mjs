#!/usr/bin/env node

import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

function parseMajor(versionText) {
  const match = versionText.match(/(\d+)(?:\.\d+)?(?:\.\d+)?/)
  return match ? Number.parseInt(match[1], 10) : null
}

function readNodeMajorFromNvmrc(nvmrcPath, fallbackMajor = 22) {
  if (!existsSync(nvmrcPath)) return fallbackMajor
  const major = Number.parseInt(readFileSync(nvmrcPath, 'utf8').trim(), 10)
  return Number.isFinite(major) ? major : fallbackMajor
}

function findBundledNpmCli(nodeBinary = process.execPath) {
  return path.resolve(path.dirname(nodeBinary), '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js')
}

function findInstalledNodeBinary(allowedMajors) {
  const majorPreference = [...new Set(allowedMajors)]
  const versionsDir = path.join(process.env.NVM_DIR ?? path.join(os.homedir(), '.nvm'), 'versions', 'node')
  if (!existsSync(versionsDir)) return null
  const parseVersion = (d) => { const m = d.match(/^v(\d+)\.(\d+)\.(\d+)$/); return m ? { dirname: d, major: +m[1], minor: +m[2], patch: +m[3] } : null }
  const compareDesc = (a, b) => a.major !== b.major ? b.major - a.major : a.minor !== b.minor ? b.minor - a.minor : b.patch - a.patch
  const versions = readdirSync(versionsDir).map(parseVersion).filter(Boolean)
    .filter((v) => majorPreference.includes(v.major))
    .sort((a, b) => {
      const ai = majorPreference.indexOf(a.major), bi = majorPreference.indexOf(b.major)
      return ai !== bi ? ai - bi : compareDesc(a, b)
    })
  for (const v of versions) {
    const bin = path.join(versionsDir, v.dirname, 'bin', process.platform === 'win32' ? 'node.exe' : 'node')
    if (existsSync(bin)) return bin
  }
  return null
}

function maybeReexecWithCompatibleNode({ allowedMajors, contextLabel, guardEnvVar = 'PTI_SETUP_NODE_REEXEC' }) {
  if (allowedMajors.includes(parseMajor(process.versions.node))) return
  if (process.env[guardEnvVar] === '1') return
  const target = findInstalledNodeBinary(allowedMajors)
  if (!target || target === process.execPath) return
  console.log(`[INFO] ${contextLabel}: re-executing with ${target}`)
  const r = spawnSync(target, [process.argv[1], ...process.argv.slice(2)], {
    stdio: 'inherit',
    env: { ...process.env, PATH: [path.dirname(target), process.env.PATH].filter(Boolean).join(path.delimiter), [guardEnvVar]: '1' },
  })
  if (r.error) throw new Error(`failed to re-execute setup with ${target}: ${r.error.message}`)
  process.exit(r.status ?? 1)
}

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url))
const WORKSPACE_ROOT = path.resolve(SCRIPT_DIR, '..')
const LOCAL_BIN_DIR = path.join(os.homedir(), '.local', 'bin')
const CARGO_BIN_DIR = path.join(os.homedir(), '.cargo', 'bin')

const MODULES = {
  Backend: {
    projectName: 'Isego Backend',
    dir: 'Backend',
    ensureEnv: true,
    dockerCheck: true,
    isolatedTestingConfig: {
      examplePath: 'testing/example-user.example.json',
      localPath: 'testing/example-user.local.json',
      label: 'local testing user config',
    },
    nextSteps: [
      'Local development: ./dev.sh start',
      'Load testing user: ./dev.sh load-test-user',
      'Docker: docker compose up -d --build',
    ],
    preSteps: ['backendCryptoToolchain'],
  },
  SharedUi: {
    projectName: 'Isego Shared UI',
    dir: 'Shared/ui',
    nextSteps: ['Consumed by Frontend and Blockchain through the @isego/ui alias'],
  },
  SharedCli: {
    projectName: 'PTI Shared CLI',
    dir: 'Shared/cli',
    nextSteps: ['Typecheck: npm run check'],
  },
  CA: {
    projectName: 'Isego CA',
    dir: 'CA',
    ensureEnv: true,
    dockerCheck: true,
    nextSteps: [
      'Local development: ./dev.sh start',
      'Docker: docker compose up -d --build',
    ],
  },
  Frontend: {
    projectName: 'Isego Frontend',
    dir: 'Frontend',
    ensureEnv: true,
    nextSteps: ['Local development: ./dev.sh start'],
  },
  Relayer: {
    projectName: 'Isego Relayer',
    dir: 'Blockchain/Relayer',
    ensureEnv: true,
    nextSteps: ['Local development: ./dev.sh start'],
  },
  Ceremonies: {
    projectName: 'ISEGO Ceremonies',
    dir: 'Ceremonies',
    preSteps: ['trusteesCryptoCore'],
    nextSteps: [
      'Start router: npm run router:local:start',
      'Start trustees: npm run trustees:start',
      'Local DKG: npm run dkg:start:local',
      'Docker: docker compose -f Ceremonies/docker-compose.yml up -d --build',
    ],
  },
  Blockchain: {
    projectName: 'Isego Auditor Explorer',
    dir: 'Blockchain',
    nextSteps: ['Auditor web app: ./dev.sh start'],
  },
}

function info(message) {
  console.log(`[INFO] ${message}`)
}

function ok(message) {
  console.log(`[OK] ${message}`)
}

function warn(message) {
  console.warn(`[WARN] ${message}`)
}

function fail(message) {
  throw new Error(message)
}

function parseFlags(values) {
  const options = {
    skipNpmInstall: false,
    skipEnv: false,
    skipDockerCheck: false,
    skipPresteps: false,
    help: false,
  }

  for (const value of values) {
    if (value === '--skip-npm-install') {
      options.skipNpmInstall = true
      continue
    }
    if (value === '--skip-env') {
      options.skipEnv = true
      continue
    }
    if (value === '--skip-docker-check') {
      options.skipDockerCheck = true
      continue
    }
    if (value === '--skip-presteps') {
      options.skipPresteps = true
      continue
    }
    if (value === '--help') {
      options.help = true
      continue
    }
    fail(`Unknown flag: ${value}`)
  }

  return options
}

function moduleDir(config) {
  return path.join(WORKSPACE_ROOT, config.dir)
}

function moduleCacheDir(config) {
  return path.join(moduleDir(config), '.cache')
}

function buildEnv(config) {
  const cacheDir = moduleCacheDir(config)
  const npmCacheDir = path.join(cacheDir, 'npm')
  mkdirSync(cacheDir, { recursive: true })
  mkdirSync(npmCacheDir, { recursive: true })

  return {
    ...process.env,
    PATH: [LOCAL_BIN_DIR, CARGO_BIN_DIR, process.env.PATH].filter(Boolean).join(path.delimiter),
    npm_config_cache: process.env.npm_config_cache ?? npmCacheDir,
    XDG_CACHE_HOME: process.env.XDG_CACHE_HOME ?? cacheDir,
  }
}

function run(commandName, args, config, { cwd = moduleDir(config), env = buildEnv(config), stdio = 'inherit', allowFailure = false } = {}) {
  const result = spawnSync(commandName, args, {
    cwd,
    env,
    stdio,
  })

  if (allowFailure) {
    return result
  }

  if (result.error) {
    fail(`${commandName} ${args.join(' ')} could not be executed: ${result.error.message}`)
  }

  if (result.status !== 0) {
    fail(`${commandName} ${args.join(' ')} failed with exit code ${result.status ?? 'unknown'}`)
  }

  return result
}

function runCapture(commandName, args, config) {
  const result = run(commandName, args, config, { stdio: 'pipe' })
  return String(result.stdout ?? '').trim()
}

function readProcessOutput(result) {
  return [
    String(result.stdout ?? ''),
    String(result.stderr ?? ''),
  ].join('\n')
}

function hasCommand(commandName, config) {
  const locator = process.platform === 'win32' ? 'where' : 'which'
  const result = spawnSync(locator, [commandName], {
    env: buildEnv(config),
    stdio: 'ignore',
  })
  return result.status === 0
}

function detectNpmCliPath() {
  const bundledNpmCli = findBundledNpmCli(process.execPath)

  if (existsSync(bundledNpmCli)) {
    return bundledNpmCli
  }

  if (process.env.npm_execpath) {
    return process.env.npm_execpath
  }

  return null
}

function npmRunner() {
  const npmCliPath = detectNpmCliPath()
  if (npmCliPath) {
    return {
      commandName: process.execPath,
      argsPrefix: [npmCliPath],
    }
  }

  return {
    commandName: process.platform === 'win32' ? 'npm.cmd' : 'npm',
    argsPrefix: [],
  }
}

function runNpm(args, config, options = {}) {
  const { commandName, argsPrefix } = npmRunner()
  return run(commandName, [...argsPrefix, ...args], config, options)
}

function readRequiredNodeMajor(config) {
  return readNodeMajorFromNvmrc(path.join(moduleDir(config), '.nvmrc'), 22)
}

function ensureNodeVersion(config) {
  const requiredMajor = readRequiredNodeMajor(config)
  const currentMajor = parseMajor(process.versions.node)
  if (currentMajor !== requiredMajor) {
    fail(`Node v${process.versions.node} is not compatible with ${config.projectName}. Use Node ${requiredMajor} and run npm run setup again.`)
  }

  ok(`Compatible Node version: v${process.versions.node}`)
}

function ensureNpmAvailable(config) {
  if (!detectNpmCliPath() && !hasCommand('npm', config)) {
    fail(`npm is not available for ${config.projectName}.`)
  }

  ok('npm available')
}

function ensureEnvFile(config, options) {
  if (options.skipEnv) {
    info('Skipping .env preparation by flag.')
    return
  }

  if (!config.ensureEnv) {
    return
  }

  const currentEnvPath = path.join(moduleDir(config), '.env')
  const exampleEnvPath = path.join(moduleDir(config), '.env.example')
  if (!existsSync(exampleEnvPath) || existsSync(currentEnvPath)) {
    return
  }

  info('Creating .env from .env.example...')
  copyFileSync(exampleEnvPath, currentEnvPath)
}

function ensureIsolatedTestingConfig(config, options) {
  if (options.skipEnv) {
    return
  }

  if (!config.isolatedTestingConfig) {
    return
  }

  const exampleConfigPath = path.join(moduleDir(config), config.isolatedTestingConfig.examplePath)
  const localConfigPath = path.join(moduleDir(config), config.isolatedTestingConfig.localPath)
  if (!existsSync(exampleConfigPath) || existsSync(localConfigPath)) {
    return
  }

  info(`Creating ${config.isolatedTestingConfig.label} from ${config.isolatedTestingConfig.examplePath}...`)
  copyFileSync(exampleConfigPath, localConfigPath)
}

function ensureExtraDirs(config) {
  for (const relativeDir of config.extraDirs ?? []) {
    mkdirSync(path.join(moduleDir(config), relativeDir), { recursive: true })
  }
}

function ensureNpmDependencies(config, options) {
  if (options.skipNpmInstall) {
    info('Skipping JS dependency installation by flag.')
    return
  }

  const lockPath = path.join(moduleDir(config), 'package-lock.json')
  if (existsSync(lockPath)) {
    info('Installing JS dependencies with npm ci...')
    const install = runNpm(['ci', '--no-audit', '--no-fund'], config, {
      allowFailure: true,
      stdio: 'pipe',
    })
    if (install.status === 0) {
      return
    }

    const installOutput = readProcessOutput(install)
    if (installOutput.includes('can only install packages when your package.json and package-lock.json') || installOutput.includes('Missing:')) {
      warn('package-lock.json is out of sync; resynchronizing the lockfile with npm install...')
      runNpm(['install', '--package-lock-only', '--no-audit', '--no-fund'], config)

      info('Retrying npm ci after updating package-lock.json...')
      runNpm(['ci', '--no-audit', '--no-fund'], config)
      return
    }

    warn('npm ci failed; trying npm install...')
    runNpm(['install', '--no-audit', '--no-fund'], config)
    return
  }

  info('Installing JS dependencies with npm install...')
  runNpm(['install', '--no-audit', '--no-fund'], config)
}

function ensureBackendCryptoToolchain(config) {
  if (process.env.PTI_SKIP_CRYPTO_TOOLCHAIN_SETUP === '1') {
    return
  }

  if (hasCommand('wasm-pack', config) || existsSync(path.join(CARGO_BIN_DIR, 'wasm-pack'))) {
    ok('ZK toolchain available for Backend')
    return
  }

  const circuitDir = path.join(WORKSPACE_ROOT, 'Circuit-ZK')
  if (!existsSync(path.join(circuitDir, 'package.json'))) {
    warn('Circuit-ZK was not found. Artifact preparation will fail until npm --prefix ./Circuit-ZK run setup is executed.')
    return
  }

  info('Backend needs the Circuit-ZK toolchain to compile cryptographic artifacts...')
  runNpm(['--prefix', circuitDir, 'run', 'setup'], config)
}

function ensureTrusteesCryptoCore(config) {
  const nodeArtifact = path.join(WORKSPACE_ROOT, 'Circuit-ZK', 'crypto-core', 'pkg', 'node', 'crypto_core.js')
  if (existsSync(nodeArtifact)) {
    ok('Precompiled crypto-core artifact available for Trustees')
    return
  }

  const circuitDir = path.join(WORKSPACE_ROOT, 'Circuit-ZK')
  if (!existsSync(path.join(circuitDir, 'package.json'))) {
    fail('Circuit-ZK was not found and Trustees requires precompiled crypto-core.')
  }

  info('Trustees needs crypto-core compiled before installing dependencies...')
  runNpm(['--prefix', circuitDir, 'run', 'build:crypto-core'], config)
}

const PRESTEP_HANDLERS = {
  backendCryptoToolchain: ensureBackendCryptoToolchain,
  trusteesCryptoCore: ensureTrusteesCryptoCore,
}

function runPreSteps(config, options) {
  if (options.skipPresteps) {
    info('Skipping module pre-steps by flag.')
    return
  }

  for (const preStep of config.preSteps ?? []) {
    PRESTEP_HANDLERS[preStep]?.(config)
  }
}

function reportDockerStatus(config, options) {
  if (!config.dockerCheck || options.skipDockerCheck) {
    return
  }

  if (!hasCommand('docker', config)) {
    warn('Docker is not installed. This module Docker workflow will not be available.')
    return
  }

  const dockerInfo = run('docker', ['info'], config, { stdio: 'ignore', allowFailure: true })
  if (dockerInfo.status !== 0) {
    warn('Docker is installed but the daemon is not responding. This module Docker workflow will not be available.')
    return
  }

  const composeVersion = run('docker', ['compose', 'version'], config, { stdio: 'ignore', allowFailure: true })
  if (composeVersion.status !== 0) {
    warn('Docker Compose v2 is not available. This module Docker workflow will not be available.')
    return
  }

  ok('Docker and Docker Compose available')
}

function printHeader(config) {
  console.log('===================================')
  console.log(`  ${config.projectName} - Setup`)
  console.log('===================================')
  console.log('')
}

function printHelp() {
  console.log('Usage:')
  console.log('  node ./scripts/module-setup.mjs <Backend|CA|Ceremonies|Frontend|Relayer|Blockchain|SharedUi|SharedCli>')
  console.log('  Flags: --skip-npm-install --skip-env --skip-docker-check --skip-presteps')
}

try {
  const moduleName = process.argv[2]
  const options = parseFlags(process.argv.slice(3))

  if (options.help || !moduleName) {
    printHelp()
    process.exit(moduleName ? 0 : 1)
  }

  const config = MODULES[moduleName]
  if (!config) {
    fail(`Unknown module: ${moduleName}`)
  }

  maybeReexecWithCompatibleNode({
    allowedMajors: [readRequiredNodeMajor(config)],
    contextLabel: `${config.projectName} setup`,
    guardEnvVar: 'PTI_MODULE_SETUP_NODE_REEXEC',
  })

  printHeader(config)
  ensureNodeVersion(config)
  ensureNpmAvailable(config)
  ensureEnvFile(config, options)
  ensureIsolatedTestingConfig(config, options)
  ensureExtraDirs(config)
  runPreSteps(config, options)
  ensureNpmDependencies(config, options)
  reportDockerStatus(config, options)

  console.log('')
  ok('Setup complete')
  if ((config.nextSteps ?? []).length > 0) {
    console.log('Next steps:')
    for (const step of config.nextSteps) {
      console.log(`  - ${step}`)
    }
  }
} catch (error) {
  console.error(`[ERROR] ${error.message}`)
  process.exit(1)
}

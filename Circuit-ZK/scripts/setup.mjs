#!/usr/bin/env node

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { findBundledNpmCli, maybeReexecWithCompatibleNode, parseMajor } from '../../scripts/node-runtime.mjs'

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url))
const PROJECT_DIR = path.resolve(SCRIPT_DIR, '..')
const PROJECT_NAME = 'Circuit-ZK'
const PACKAGE_JSON_PATH = path.join(PROJECT_DIR, 'package.json')
const LOCAL_BIN_DIR = path.join(os.homedir(), '.local', 'bin')
const CARGO_BIN_DIR = path.join(os.homedir(), '.cargo', 'bin')
const PROJECT_CACHE_DIR = path.join(PROJECT_DIR, '.cache')
const NPM_CACHE_DIR = path.join(PROJECT_CACHE_DIR, 'npm')

const argv = process.argv.slice(2)
const COMMANDS = new Set(['setup', 'doctor', 'help'])
const command = argv[0] && !argv[0].startsWith('-') ? argv[0] : 'setup'
const flags = command === 'setup' ? argv.filter((value, index) => index > 0 || argv[0]?.startsWith('-')) : argv.slice(1)

const options = parseFlags(flags)
const packageJson = JSON.parse(readFileSync(PACKAGE_JSON_PATH, 'utf8'))
const SUPPORTED_NODE_MAJORS = [...new Set([...(packageJson.engines?.node ?? '').matchAll(/\^(\d+)/g)].map((match) => Number.parseInt(match[1], 10)))]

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
  const knownFlags = new Set([
    '--skip-npm-install',
    '--skip-tool-installs',
    '--skip-verify',
    '--skip-build',
    '--help',
  ])

  for (const value of values) {
    if (!knownFlags.has(value)) {
      fail(`Flag no reconocido: ${value}`)
    }
  }

  return {
    skipNpmInstall: values.includes('--skip-npm-install'),
    skipToolInstalls: values.includes('--skip-tool-installs'),
    skipVerify: values.includes('--skip-verify'),
    skipBuild: values.includes('--skip-build'),
    help: values.includes('--help'),
  }
}

function buildEnv() {
  mkdirSync(PROJECT_CACHE_DIR, { recursive: true })
  mkdirSync(NPM_CACHE_DIR, { recursive: true })

  return {
    ...process.env,
    PATH: [LOCAL_BIN_DIR, CARGO_BIN_DIR, process.env.PATH].filter(Boolean).join(path.delimiter),
    npm_config_cache: process.env.npm_config_cache ?? NPM_CACHE_DIR,
    XDG_CACHE_HOME: process.env.XDG_CACHE_HOME ?? PROJECT_CACHE_DIR,
  }
}

function run(commandName, args, { cwd = PROJECT_DIR, env = buildEnv(), stdio = 'inherit', allowFailure = false } = {}) {
  const result = spawnSync(commandName, args, {
    cwd,
    env,
    stdio,
  })

  if (allowFailure) {
    return result
  }

  if (result.error) {
    fail(`${commandName} ${args.join(' ')} no se pudo ejecutar: ${result.error.message}`)
  }

  if (result.status !== 0) {
    fail(`${commandName} ${args.join(' ')} fallo con codigo ${result.status ?? 'desconocido'}`)
  }

  return result
}

function runCapture(commandName, args, options = {}) {
  const result = run(commandName, args, {
    ...options,
    stdio: 'pipe',
  })
  return String(result.stdout ?? '').trim()
}

function readProcessOutput(result) {
  return [
    String(result.stdout ?? ''),
    String(result.stderr ?? ''),
  ].join('\n')
}

function hasCommand(commandName) {
  const locator = process.platform === 'win32' ? 'where' : 'which'
  const result = spawnSync(locator, [commandName], {
    env: buildEnv(),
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

function runNpm(args, options = {}) {
  const { commandName, argsPrefix } = npmRunner()
  return run(commandName, [...argsPrefix, ...args], options)
}

function readFirstLine(commandName, args) {
  return runCapture(commandName, args).split(/\r?\n/, 1)[0] ?? ''
}

function detectNpmVersion() {
  const userAgent = process.env.npm_config_user_agent
  const userAgentMatch = userAgent?.match(/\bnpm\/([0-9]+(?:\.[0-9]+){0,2})\b/)
  if (userAgentMatch) {
    return userAgentMatch[1]
  }

  const npmCliPath = detectNpmCliPath()
  if (npmCliPath) {
    const npmPackageJsonPath = path.resolve(path.dirname(npmCliPath), '..', 'package.json')
    if (existsSync(npmPackageJsonPath)) {
      const npmPackageJson = JSON.parse(readFileSync(npmPackageJsonPath, 'utf8'))
      return npmPackageJson.version
    }
  }

  if (hasCommand('npm')) {
    return runCapture(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['--version'])
  }

  return null
}

function supportedNodeMajors() {
  return SUPPORTED_NODE_MAJORS
}

function assertNodeVersion() {
  const current = process.version
  const currentMajor = parseMajor(current)
  const allowed = supportedNodeMajors()

  if (!currentMajor || !allowed.includes(currentMajor)) {
    fail(`Node ${current} no es compatible con ${PROJECT_NAME}. Usa una version con major ${allowed.join(', ')} y vuelve a ejecutar npm run setup.`)
  }

  ok(`Node compatible: ${current}`)
}

function assertNpmVersion() {
  const current = detectNpmVersion()
  if (!current) {
    fail(`npm no esta disponible. Hace falta npm >= ${packageJson.engines?.npm ?? '10'} para ${PROJECT_NAME}.`)
  }

  const currentMajor = parseMajor(current)
  const requiredMajor = parseMajor(packageJson.engines?.npm ?? '')

  if (!currentMajor || !requiredMajor || currentMajor < requiredMajor) {
    fail(`npm ${current} no es compatible con ${PROJECT_NAME}. Hace falta npm >= ${requiredMajor}.`)
  }

  ok(`npm compatible: ${current}`)
}
function ensureNpmDependencies() {
  if (existsSync(path.join(PROJECT_DIR, 'package-lock.json'))) {
    info('Instalando dependencias JS con npm ci...')
    const install = runNpm(['ci', '--no-audit', '--no-fund'], {
      allowFailure: true,
      stdio: 'pipe',
    })
    if (install.status === 0) {
      return
    }

    const installOutput = readProcessOutput(install)
    if (installOutput.includes('can only install packages when your package.json and package-lock.json') || installOutput.includes('Missing:')) {
      warn('package-lock.json esta desincronizado; resincronizando lockfile con npm install...')
      runNpm(['install', '--package-lock-only', '--no-audit', '--no-fund'])

      info('Reintentando npm ci tras actualizar package-lock.json...')
      runNpm(['ci', '--no-audit', '--no-fund'])
      return
    }

    warn('npm ci ha fallado; intentando npm install...')
    runNpm(['install', '--no-audit', '--no-fund'])
    return
  }

  info('Instalando dependencias JS con npm install...')
  runNpm(['install', '--no-audit', '--no-fund'])
}

function assertCommand(commandName, friendlyName) {
  if (!hasCommand(commandName)) {
    fail(`Falta ${friendlyName}. Instala ${friendlyName} y vuelve a ejecutar npm run setup.`)
  }
}

function ensureRustAvailable() {
  assertCommand('rustup', 'rustup')
  assertCommand('cargo', 'cargo')
  ok('Rust disponible')
}

function ensureCToolchain() {
  if (!hasCommand('cc') || !hasCommand('ar')) {
    fail('Falta toolchain C (cc y ar). Instala build-essential, clang/llvm o expone cc/ar en PATH antes de ejecutar npm run setup.')
  }

  ok('Toolchain C disponible')
}

function ensureRustTargetsAndTools({ installMissing }) {
  if (!installMissing) {
    assertCommand('wasm-pack', 'wasm-pack')
    assertCommand('wasm-bindgen', 'wasm-bindgen-cli')
    ok('wasm-pack disponible')
    ok('wasm-bindgen disponible')
    return
  }

  info('Instalando targets Rust necesarios...')
  run('rustup', ['target', 'add', 'wasm32-unknown-unknown'])

  const installedComponents = runCapture('rustup', ['component', 'list', '--installed'])
  if (installedComponents.split(/\r?\n/).includes('clippy')) {
    ok('clippy disponible')
  } else if (installMissing) {
    info('Instalando componente clippy...')
    run('rustup', ['component', 'add', 'clippy'])
  } else {
    fail('Falta clippy. Ejecuta npm run setup sin --skip-tool-installs para instalarlo.')
  }

  ensureCargoBinary('wasm-pack', {
    installMissing,
    installArgs: ['install', 'wasm-pack', '--locked'],
  })

  ensureCargoBinary('wasm-bindgen', {
    installMissing,
    installArgs: ['install', 'wasm-bindgen-cli', '--locked'],
  })
}

function ensureCargoBinary(binaryName, { installMissing, installArgs }) {
  if (hasCommand(binaryName)) {
    ok(`${binaryName} disponible`)
    return
  }

  if (!installMissing) {
    fail(`Falta ${binaryName}. Ejecuta npm run setup sin --skip-tool-installs para instalarlo.`)
  }

  info(`Instalando ${binaryName}...`)
  run('cargo', installArgs)
  ok(`${binaryName} disponible`)
}

function ensureRustSecurityTools({ installMissing }) {
  if (process.env.PTI_INSTALL_RUST_SECURITY_TOOLS !== '1') {
    info('Saltando cargo-audit y cargo-geiger (opcionales). Usa PTI_INSTALL_RUST_SECURITY_TOOLS=1 npm run setup si quieres instalarlos.')
    return
  }

  ensureOptionalCargoTool('cargo-audit', {
    installMissing,
    installArgs: ['install', 'cargo-audit', '--locked', '--features', 'vendored-openssl'],
  })

  ensureOptionalCargoTool('cargo-geiger', {
    installMissing,
    installArgs: ['install', 'cargo-geiger', '--locked', '--features', 'vendored-openssl'],
  })
}

function ensureOptionalCargoTool(binaryName, { installMissing, installArgs }) {
  if (hasCommand(binaryName)) {
    ok(`${binaryName} disponible`)
    return
  }

  if (!installMissing) {
    warn(`Falta ${binaryName}. Ejecuta npm run setup sin --skip-tool-installs para instalarlo.`)
    return
  }

  info(`Instalando ${binaryName}...`)
  const result = run('cargo', installArgs, { allowFailure: true })
  if (result.status === 0) {
    ok(`${binaryName} disponible`)
    return
  }

  warn(`No se pudo instalar ${binaryName}. El setup principal continua porque esta herramienta es opcional.`)
}

function verifyToolchain() {
  info('Verificando que crypto-core compila correctamente...')
  run('cargo', ['test', '-p', 'crypto-core', '--tests', '--no-run'])
}

function buildPrecompiledCryptoCore() {
  info('Compilando artefactos precompilados de crypto-core (web + node)...')
  run(process.execPath, [path.join(PROJECT_DIR, 'scripts', 'build-crypto-core.mjs')])
}

function printHeader() {
  console.log('===================================')
  console.log(`  ${PROJECT_NAME} - Setup`)
  console.log('===================================')
  console.log('')
}

function printHelp() {
  console.log('Uso:')
  console.log('  npm run setup')
  console.log('  npm run setup -- --skip-npm-install --skip-verify')
  console.log('  npm run doctor')
}

function doctor() {
  assertNodeVersion()
  assertNpmVersion()

  const probes = [
    ['rustup', 'rustup'],
    ['cargo', 'cargo'],
    ['wasm-pack', 'wasm-pack'],
    ['wasm-bindgen', 'wasm-bindgen-cli'],
    ['cc', 'toolchain C (cc)'],
    ['ar', 'toolchain C (ar)'],
  ]

  for (const [commandName, friendlyName] of probes) {
    if (!hasCommand(commandName)) {
      warn(`${friendlyName}: no encontrado`)
      continue
    }

    ok(`${friendlyName}: disponible`)
  }
}

function setup() {
  assertNodeVersion()
  assertNpmVersion()

  if (!options.skipNpmInstall) {
    ensureNpmDependencies()
  }

  ensureRustAvailable()
  ensureCToolchain()
  ensureRustTargetsAndTools({ installMissing: !options.skipToolInstalls })
  ensureRustSecurityTools({ installMissing: !options.skipToolInstalls })

  if (!options.skipVerify) {
    verifyToolchain()
  }

  if (!options.skipBuild) {
    buildPrecompiledCryptoCore()
  }

  console.log('')
  ok('Setup completado')
  console.log('Siguientes pasos:')
  console.log('  1. Los artefactos precompilados ya estan listos en crypto-core/pkg/')
  console.log('  2. Compilar contratos: npm run compile')
  console.log('  3. Tests Rust: npm run test:rust')
}

try {
  maybeReexecWithCompatibleNode({
    allowedMajors: supportedNodeMajors(),
    contextLabel: `${PROJECT_NAME} setup`,
    guardEnvVar: 'PTI_CIRCUIT_SETUP_NODE_REEXEC',
  })

  if (!COMMANDS.has(command)) {
    fail(`Comando no reconocido: ${command}`)
  }

  if (options.help || command === 'help') {
    printHelp()
    process.exit(0)
  }

  printHeader()

  if (command === 'doctor') {
    doctor()
  } else {
    setup()
  }
} catch (error) {
  console.error(`[ERROR] ${error.message}`)
  process.exit(1)
}

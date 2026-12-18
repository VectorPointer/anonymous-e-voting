import path from 'node:path'
import dotenv from 'dotenv'
import process from 'node:process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { maybeReexecWithCompatibleNode, readNodeMajorFromNvmrc } from '../../scripts/node-runtime.mjs'

const currentDir = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.resolve(currentDir, '..')
const requiredNodeMajor = readNodeMajorFromNvmrc(path.join(rootDir, '.nvmrc'), 22)

function printHelp() {
  console.log('Uso:')
  console.log('  npm run load:test-user')
}

async function main() {
  if (process.argv.includes('--help')) {
    printHelp()
    return
  }

  maybeReexecWithCompatibleNode({
    allowedMajors: [requiredNodeMajor],
    contextLabel: 'Backend test user load',
    guardEnvVar: 'PTI_BACKEND_TEST_USER_LOAD_NODE_REEXEC',
  })

  dotenv.config({ path: path.join(rootDir, '.env') })

  const seedModule = await import(
    pathToFileURL(path.join(rootDir, 'src', 'lib', 'test-user-seed.ts')).href
  )
  const result = await seedModule.ensureIsolatedTestingUser({ requireConfig: true })

  if (result.status === 'created') {
    console.log(`[OK] Usuario de testing creado: ${result.email}`)
    console.log(`[INFO] Config usada: ${result.configPath}`)
    return
  }

  if (result.status === 'updated') {
    console.log(`[OK] Usuario de testing actualizado: ${result.email}`)
    console.log(`[INFO] Config usada: ${result.configPath}`)
    return
  }

  if (result.status === 'kept') {
    console.log(`[OK] Usuario de testing ya existente, sin cambios: ${result.email}`)
    console.log(`[INFO] Config usada: ${result.configPath}`)
    return
  }

  throw new Error(`No se pudo cargar el usuario de testing desde ${result.configPath}`)
}

main().catch((error) => {
  console.error(`[ERROR] ${error instanceof Error ? error.message : String(error)}`)
  process.exit(1)
})

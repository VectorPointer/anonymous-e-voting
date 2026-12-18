import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const circuitRoot = path.resolve(__dirname, '..')
const blockchainContractsDir = path.resolve(circuitRoot, '..', 'Blockchain', 'contracts')
const generatedContractsDir = path.resolve(circuitRoot, '.generated', 'contracts')

async function main() {
  await rm(generatedContractsDir, { recursive: true, force: true })
  await mkdir(generatedContractsDir, { recursive: true })
  const entries = await readdir(blockchainContractsDir, { withFileTypes: true })

  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.sol')) {
      continue
    }

    const sourcePath = path.join(blockchainContractsDir, entry.name)
    const targetPath = path.join(generatedContractsDir, entry.name)
    const source = await readFile(sourcePath, 'utf8')
    await writeFile(targetPath, source, 'utf8')
  }
}

await main()

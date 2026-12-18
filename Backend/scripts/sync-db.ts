import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'

const currentDir = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.resolve(currentDir, '..')

dotenv.config({ path: path.join(rootDir, '.env') })

function npmExec(): [string, string[]] {
  if (process.env.npm_execpath) return [process.execPath, [process.env.npm_execpath]]
  return [process.platform === 'win32' ? 'npm.cmd' : 'npm', []]
}

function recentOutput(stdout: string, stderr: string): string {
  const lines = `${stdout}\n${stderr}`
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter(Boolean)

  return lines.slice(-30).join('\n')
}

const [npmBin, npmPrefix] = npmExec()
const result = spawnSync(
  npmBin,
  [...npmPrefix, 'exec', '--', 'drizzle-kit', 'push', '--force', '--config', 'drizzle.config.ts'],
  {
    cwd: rootDir,
    encoding: 'utf8',
    stdio: process.stdin.isTTY && process.stdout.isTTY ? 'inherit' : 'pipe',
    env: process.env,
    timeout: 300_000,
  },
)

if (result.error) {
  console.error(`Could not run database schema sync: ${result.error.message}`)
  process.exit(1)
}

if (result.status !== 0) {
  console.error(recentOutput(result.stdout ?? '', result.stderr ?? '') || 'Database schema sync failed.')
  process.exit(1)
}

console.log('Database schema synced.')

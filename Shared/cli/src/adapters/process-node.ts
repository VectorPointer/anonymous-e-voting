import { spawnSync } from 'node:child_process'
import type { ProcessRunner } from '../ports/process.ts'

export const nodeProcess: ProcessRunner = {
  run(command, args, opts) {
    const spawnOpts: Parameters<typeof spawnSync>[2] = {
      stdio: opts?.stdio ?? 'inherit',
    }
    if (opts?.cwd !== undefined) spawnOpts.cwd = opts.cwd
    spawnOpts.env = opts?.env ? { ...process.env, ...opts.env } : process.env
    const r = spawnSync(command, [...args], spawnOpts)
    if (r.error) throw r.error
    const result: { exitCode: number; stdout?: string; stderr?: string } = {
      exitCode: r.status ?? 1,
    }
    if (r.stdout) result.stdout = String(r.stdout)
    if (r.stderr) result.stderr = String(r.stderr)
    return result
  },
}

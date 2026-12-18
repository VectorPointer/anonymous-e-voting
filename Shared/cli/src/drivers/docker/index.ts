// DockerDriver — ContainerDriver implementation that shells out to the
// `docker` CLI. No Docker SDK dependency: the `docker` binary is assumed
// present on the host (required for VM/bare-metal deployments, P24).
//
// KubeDriver (P18) implements the same ContainerDriver interface without
// any change to the domain that calls it.

import type { ProcessRunner } from '../../ports/process.ts'
import type {
  ContainerDriver,
  ContainerConfig,
  ContainerStatus,
} from '../../ports/container.ts'

export class DockerDriver implements ContainerDriver {
  constructor(private readonly proc: ProcessRunner) {}

  async start(config: ContainerConfig): Promise<{ containerId: string }> {
    const existing = await this.status(config.name)
    if (existing?.running) return { containerId: config.name }

    const args = this.buildRunArgs(config, { detach: true })
    const r = this.proc.run('docker', args, { stdio: 'pipe' })
    if (r.exitCode !== 0) {
      throw new Error(`docker run failed (${r.exitCode}): ${r.stderr ?? ''}`)
    }
    return { containerId: (r.stdout ?? '').trim() || config.name }
  }

  async stop(name: string): Promise<void> {
    const r = this.proc.run('docker', ['stop', name], { stdio: 'pipe' })
    if (r.exitCode !== 0 && !(r.stderr ?? '').includes('No such container')) {
      throw new Error(`docker stop ${name} failed (${r.exitCode}): ${r.stderr ?? ''}`)
    }
  }

  async remove(name: string, opts: { force?: boolean } = {}): Promise<void> {
    const args = ['rm', ...(opts.force ? ['--force'] : []), name]
    const r = this.proc.run('docker', args, { stdio: 'pipe' })
    if (r.exitCode !== 0 && !(r.stderr ?? '').includes('No such container')) {
      throw new Error(`docker rm ${name} failed (${r.exitCode}): ${r.stderr ?? ''}`)
    }
  }

  async status(name: string): Promise<ContainerStatus | null> {
    const r = this.proc.run(
      'docker',
      ['inspect', '--format', '{{.State.Running}}\t{{.State.ExitCode}}\t{{.State.Health.Status}}', name],
      { stdio: 'pipe' },
    )
    if (r.exitCode !== 0) return null
    const [runningStr, exitCodeStr, healthStr] = (r.stdout ?? '').trim().split('\t')
    const running = runningStr === 'true'
    const exitCode = exitCodeStr ? Number(exitCodeStr) : undefined
    const health = parseHealth(healthStr)
    return { name, running, exitCode, health }
  }

  async run(
    config: ContainerConfig & { rm?: boolean },
  ): Promise<{ exitCode: number; stdout: string; stderr: string }> {
    const args = this.buildRunArgs(config, { detach: false, rm: config.rm ?? true })
    const r = this.proc.run('docker', args, { stdio: 'pipe' })
    return {
      exitCode: r.exitCode,
      stdout: r.stdout ?? '',
      stderr: r.stderr ?? '',
    }
  }

  private buildRunArgs(
    config: ContainerConfig,
    flags: { detach?: boolean; rm?: boolean },
  ): readonly string[] {
    const args: string[] = ['run']
    if (flags.detach) args.push('--detach')
    if (flags.rm) args.push('--rm')
    args.push('--name', config.name)

    if (config.networkMode) {
      args.push('--network', config.networkMode)
    } else if (config.network) {
      args.push('--network', config.network)
    }

    if (config.restart) args.push('--restart', config.restart)
    for (const v of config.volumes ?? []) args.push('--volume', v)
    for (const p of config.ports ?? []) args.push('--publish', p)
    for (const [k, v] of Object.entries(config.env ?? {})) args.push('--env', `${k}=${v}`)
    for (const [k, v] of Object.entries(config.labels ?? {})) args.push('--label', `${k}=${v}`)

    args.push(config.image)
    args.push(...(config.args ?? []))
    return args
  }
}

function parseHealth(s?: string): ContainerStatus['health'] {
  if (!s || s === '<nil>' || s === '') return 'none'
  if (s === 'healthy') return 'healthy'
  if (s === 'unhealthy') return 'unhealthy'
  if (s === 'starting') return 'starting'
  return 'none'
}

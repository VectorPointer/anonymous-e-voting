// ContainerDriver port — abstract interface for container lifecycle operations.
// Implementations: DockerDriver (today), KubeDriver (P18).
// The domain never calls Docker directly; it calls ContainerDriver.

export interface ContainerConfig {
  readonly image: string
  readonly name: string
  readonly network?: string
  readonly networkMode?: 'host' | 'bridge'
  readonly volumes?: readonly string[]         // e.g. ["/host/path:/container/path"]
  readonly ports?: readonly string[]           // e.g. ["8545:8545"]
  readonly env?: Readonly<Record<string, string>>
  readonly args?: readonly string[]
  readonly restart?: 'no' | 'always' | 'unless-stopped'
  readonly labels?: Readonly<Record<string, string>>
}

export interface ContainerStatus {
  readonly name: string
  readonly running: boolean
  readonly exitCode?: number
  readonly health?: 'healthy' | 'unhealthy' | 'starting' | 'none'
}

export interface ContainerDriver {
  /** Start a container; idempotent if already running. */
  start(config: ContainerConfig): Promise<{ containerId: string }>

  /** Stop a running container by name. No-op if not running. */
  stop(name: string): Promise<void>

  /** Remove a stopped container by name. No-op if absent. */
  remove(name: string, opts?: { force?: boolean }): Promise<void>

  /** Return status of a container by name. Returns null if absent. */
  status(name: string): Promise<ContainerStatus | null>

  /** Run a one-shot command (like docker run --rm) and return exit code + output. */
  run(config: ContainerConfig & { rm?: boolean }): Promise<{ exitCode: number; stdout: string; stderr: string }>
}

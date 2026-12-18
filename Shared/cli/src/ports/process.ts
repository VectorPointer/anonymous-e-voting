// ProcessRunner port. The single seam through which the CLI shells out.
// Adapters: NodeProcessRunner (local), KubeJobRunner (P18).

export interface RunOptions {
  readonly cwd?: string
  readonly env?: Readonly<Record<string, string>>
  readonly stdio?: 'inherit' | 'pipe'
}

export interface RunResult {
  readonly exitCode: number
  readonly stdout?: string
  readonly stderr?: string
}

export interface ProcessRunner {
  run(command: string, args: readonly string[], opts?: RunOptions): RunResult
}

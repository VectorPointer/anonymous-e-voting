import { readFile } from 'node:fs/promises'
import { JobExecutionError, type ExecutionSpec, type JobHandler, type JobLogHandler, type JobRunner } from './types.js'
import type { PublicJob } from './job-repository.js'
import { logger } from '../../lib/logger.js'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type K8sAny = any

/**
 * Executes a job by creating a Kubernetes batch/v1 Job, streaming its pod
 * logs into the sink, and reading the result artifact from a shared
 * emptyDir (the job writes its result JSON there; a sidecar uploads it
 * via HTTP back to the orchestrator — see Fase 3).
 *
 * In this codebase we keep the implementation minimal: it relies on
 * `@kubernetes/client-node` which is loaded dynamically so local-dev does
 * not need the dependency installed.
 */
export class K8sJobRunner implements JobRunner {
  private batchApi: K8sAny | null = null
  private coreApi: K8sAny | null = null

  private async apis(): Promise<{ batch: K8sAny, core: K8sAny }> {
    if (this.batchApi && this.coreApi) {
      return { batch: this.batchApi, core: this.coreApi }
    }
    // Dynamic string import so TS doesn't require the types at compile time.
    // The dependency is optional and only present in production images.
    const specifier = '@kubernetes/client-node'
    const mod: K8sAny = await (new Function('s', 'return import(s)'))(specifier)
      .catch((err: Error) => {
        throw new JobExecutionError(
          `K8sJobRunner requires @kubernetes/client-node: ${err.message}`,
        )
      })
    const kc = new mod.KubeConfig()
    if (process.env.KUBECONFIG) kc.loadFromFile(process.env.KUBECONFIG)
    else kc.loadFromCluster()
    this.batchApi = kc.makeApiClient(mod.BatchV1Api)
    this.coreApi = kc.makeApiClient(mod.CoreV1Api)
    return { batch: this.batchApi, core: this.coreApi }
  }

  async run(
    job: PublicJob,
    handler: JobHandler,
    sink: JobLogHandler,
  ): Promise<{ result: Record<string, unknown> }> {
    const plan = await handler.plan(job)
    if ('skip' in plan && plan.skip) {
      await sink.onLog('meta', `[skip] ${job.kind} already satisfied\n`)
      return { result: plan.result }
    }
    const spec = plan as ExecutionSpec

    if (!spec.image) {
      throw new JobExecutionError(
        `K8sJobRunner requires the ExecutionSpec.image field for kind=${job.kind}`,
      )
    }

    const { batch, core } = await this.apis()
    const namespace = process.env.JOB_NAMESPACE ?? 'isego'
    const manifest = this.buildManifest(job, spec, namespace)

    await sink.onLog('meta', `[k8s] creating Job ${manifest.metadata.name} in ns=${namespace}\n`)
    await batch.createNamespacedJob(namespace, manifest)

    const podName = await this.waitForPod(core, namespace, manifest.metadata.name, sink)
    await this.streamLogs(core, namespace, podName, sink)
    await this.waitForCompletion(batch, namespace, manifest.metadata.name)

    let artifact: Record<string, unknown> | null = null
    if (spec.resultArtifactPath) {
      try {
        const raw = await readFile(spec.resultArtifactPath, 'utf8')
        artifact = JSON.parse(raw) as Record<string, unknown>
      } catch (err) {
        logger.warn('Could not read shared result artifact', { error: (err as Error).message })
      }
    }

    const result = await handler.finalize(job, artifact)
    return { result }
  }

  private buildManifest(job: PublicJob, spec: ExecutionSpec, namespace: string): K8sAny {
    const name = `isego-${job.kind.toLowerCase().replace('_', '-')}-${job.id.slice(0, 8)}`
    const env = Object.entries(spec.env).map(([key, value]) => ({ name: key, value }))

    return {
      apiVersion: 'batch/v1',
      kind: 'Job',
      metadata: {
        name,
        namespace,
        labels: {
          'app.kubernetes.io/part-of': 'isego',
          'isego.io/job-kind': job.kind,
          'isego.io/portal-election-id': job.portalElectionId,
          'isego.io/job-id': job.id,
        },
      },
      spec: {
        backoffLimit: 0,
        ttlSecondsAfterFinished: 3600,
        template: {
          metadata: { labels: { 'isego.io/job-id': job.id } },
          spec: {
            restartPolicy: 'Never',
            serviceAccountName: 'isego-job-runner',
            securityContext: {
              runAsNonRoot: true,
              runAsUser: 10001,
              seccompProfile: { type: 'RuntimeDefault' },
            },
            containers: [{
              name: 'job',
              image: spec.image,
              command: [spec.command, ...spec.args],
              env,
              securityContext: {
                allowPrivilegeEscalation: false,
                readOnlyRootFilesystem: true,
                capabilities: { drop: ['ALL'] },
              },
              resources: {
                requests: { cpu: '250m', memory: '256Mi' },
                limits: { cpu: '2', memory: '2Gi' },
              },
            }],
          },
        },
      },
    }
  }

  private async waitForPod(
    core: K8sAny, namespace: string, jobName: string, sink: JobLogHandler,
  ): Promise<string> {
    for (let i = 0; i < 60; i++) {
      const { body } = await core.listNamespacedPod(
        namespace, undefined, undefined, undefined, undefined, `job-name=${jobName}`,
      )
      const pod = body.items[0]
      if (pod?.status?.phase && pod.status.phase !== 'Pending') {
        await sink.onLog('meta', `[k8s] pod ${pod.metadata.name} phase=${pod.status.phase}\n`)
        return pod.metadata.name as string
      }
      await new Promise((resolve) => setTimeout(resolve, 2_000))
    }
    throw new JobExecutionError(`Timed out waiting for pod of job ${jobName}`)
  }

  private async streamLogs(
    core: K8sAny, namespace: string, podName: string, sink: JobLogHandler,
  ): Promise<void> {
    const { body } = await core.readNamespacedPodLog(
      podName, namespace, undefined, /* follow */ true,
    )
    if (typeof body === 'string') {
      for (const line of body.split(/\r?\n/)) {
        if (line) await sink.onLog('stdout', `${line}\n`)
      }
    }
  }

  private async waitForCompletion(
    batch: K8sAny, namespace: string, jobName: string,
  ): Promise<void> {
    for (let i = 0; i < 600; i++) {
      const { body } = await batch.readNamespacedJob(jobName, namespace)
      if (body.status?.succeeded && body.status.succeeded > 0) return
      if (body.status?.failed && body.status.failed > 0) {
        throw new JobExecutionError(`Job ${jobName} failed (failed=${body.status.failed})`)
      }
      await new Promise((resolve) => setTimeout(resolve, 2_000))
    }
    throw new JobExecutionError(`Timed out waiting for completion of ${jobName}`)
  }
}

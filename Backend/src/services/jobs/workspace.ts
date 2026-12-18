import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))

/** Absolute path to the repository root (the directory that contains
 *  Backend/, Frontend/, Relayer/, DevOps/ ...). */
export const WORKSPACE_ROOT = path.resolve(here, '../../../..')

export const BACKEND_ROOT = path.resolve(WORKSPACE_ROOT, 'Backend')
export const DEVOPS_ROOT = path.resolve(WORKSPACE_ROOT, 'DevOps')
export const TRUSTEES_ROOT = path.resolve(WORKSPACE_ROOT, 'Trustees')

export function electionArtifactsDir(portalElectionId: string): string {
  return path.resolve(BACKEND_ROOT, 'public-artifacts', 'elections', portalElectionId)
}

export function defaultDeploymentOutputPath(portalElectionId: string): string {
  const base = process.env.BASE_DATA_DIR
    || path.join(
      process.env.XDG_STATE_HOME || path.join(process.env.HOME || '/tmp', '.local', 'state'),
      'pti-project',
      'besu-local',
    )
  return path.join(base, 'deployments', `${portalElectionId}.json`)
}

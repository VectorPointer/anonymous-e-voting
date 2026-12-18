import { randomUUID } from 'node:crypto'
import type { Request, Response } from 'express'
import { InternalErrorCode } from '../../../../Shared/internal-api/errors.js'
import type { ChainRuntimeManager } from '../services/chain-runtime-manager.service.js'
import type { VoteIntentStore } from '../services/vote-intent-store.service.js'

export interface RelayerAdminDependencies {
  readonly internalApiKey: string
  readonly chainRuntimeManager: ChainRuntimeManager
  readonly voteStore: VoteIntentStore
}

function traceId(req: Request): string {
  const provided = req.header('X-Request-ID')?.trim()
  return provided || randomUUID()
}

function internalError(res: Response, status: number, code: string, message: string, id: string): Response {
  return res.status(status).json({ code, message, service: 'relayer', traceId: id })
}

function requireInternal(req: Request, res: Response, internalApiKey: string, id: string): boolean {
  const auth = req.header('Authorization') ?? ''
  const caller = req.header('X-Caller-Service')?.trim() ?? ''
  if (auth !== `Bearer ${internalApiKey}` || !caller) {
    internalError(res, 401, InternalErrorCode.UNAUTHORIZED, 'Unauthorized internal request', id)
    return false
  }
  return true
}

function chainRefParam(req: Request): string {
  return typeof req.params.chainRef === 'string' ? req.params.chainRef.trim() : ''
}

export function createAdminDrainController(deps: RelayerAdminDependencies) {
  return async function handleDrain(req: Request, res: Response): Promise<Response | void> {
    const id = traceId(req)
    if (!requireInternal(req, res, deps.internalApiKey, id)) return
    const chainRef = chainRefParam(req)
    if (!chainRef) return internalError(res, 400, InternalErrorCode.VALIDATION_ERROR, 'chainRef is required', id)
    if (!deps.chainRuntimeManager.hasChain(chainRef)) {
      return internalError(res, 404, InternalErrorCode.CHAIN_NOT_FOUND, `Chain '${chainRef}' is not registered.`, id)
    }
    const workload = await deps.voteStore.getWorkloadSummary(chainRef)
    return res.status(200).json({ drained: workload.active === 0, workload })
  }
}

export function createAdminDisableController(deps: RelayerAdminDependencies) {
  return async function handleDisable(req: Request, res: Response): Promise<Response | void> {
    const id = traceId(req)
    if (!requireInternal(req, res, deps.internalApiKey, id)) return
    const chainRef = chainRefParam(req)
    if (!chainRef) return internalError(res, 400, InternalErrorCode.VALIDATION_ERROR, 'chainRef is required', id)
    if (!deps.chainRuntimeManager.hasChain(chainRef)) {
      return internalError(res, 404, InternalErrorCode.CHAIN_NOT_FOUND, `Chain '${chainRef}' is not registered.`, id)
    }
    const workload = await deps.voteStore.getWorkloadSummary(chainRef)
    if (workload.active > 0) {
      return res.status(409).json({
        code: InternalErrorCode.CHAIN_HAS_ACTIVE_WORK,
        message: 'Chain still has active relayer work.',
        service: 'relayer',
        traceId: id,
        workload,
      })
    }
    const disabled = await deps.chainRuntimeManager.disableChain(
      chainRef,
      'disabled by relayer internal lifecycle after election close',
    )
    if (!disabled) {
      return internalError(res, 404, InternalErrorCode.CHAIN_NOT_FOUND, `Chain '${chainRef}' is not registered.`, id)
    }
    return res.status(200).json({ chainRef, paused: true, workload })
  }
}

export function createAdminEnableController(deps: RelayerAdminDependencies) {
  return async function handleEnable(req: Request, res: Response): Promise<Response | void> {
    const id = traceId(req)
    if (!requireInternal(req, res, deps.internalApiKey, id)) return
    const chainRef = chainRefParam(req)
    if (!chainRef) return internalError(res, 400, InternalErrorCode.VALIDATION_ERROR, 'chainRef is required', id)
    if (!await deps.chainRuntimeManager.enableChain(chainRef)) {
      return internalError(res, 404, InternalErrorCode.CHAIN_NOT_FOUND, `Chain '${chainRef}' is not registered.`, id)
    }
    return res.status(200).json({ chainRef, paused: false })
  }
}

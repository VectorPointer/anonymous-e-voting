import type { Request, Response } from 'express'
import { z } from 'zod'
import { CeremonyConflictError, CeremonyNotFoundError, InvalidRequestError, RouterError } from '../domain/errors.js'
import type { Logger } from '../domain/logger.js'
import type { TallySessionFactory } from '../ceremonies/tally/tally-session-factory.js'
import type { TallySession } from '../ceremonies/tally/tally-session.js'
import type { WsSessionRouter } from '../transport/ws-session-router.js'

const hex0x = (bytes: number) => z.string().regex(new RegExp(`^0x[0-9a-fA-F]{${bytes * 2}}$`))

const createTallySchema = z.object({
  tallyId: z.string().trim().min(1),
  portalElectionId: z.string().trim().min(1),
  protocolElectionId: hex0x(32),
  ceremonyId: z.string().trim().min(1),
  threshold: z.number().int().min(1),
  candidateCount: z.number().int().min(1),
  maxVoters: z.number().int().min(1),
  chain: z.object({
    chainRef: z.string().trim().min(1),
    chainId: z.number().int().min(1),
    rpcUrl: z.string().url().refine((value) => /^https?:\/\//i.test(value), 'chain.rpcUrl must be an http(s):// URL'),
  }),
  contractAddress: z.string().regex(/^0x[0-9a-fA-F]{40}$/),
  tallyPublicKey: hex0x(64),
  trustees: z.array(z.object({
    trusteeId: z.string().trim().min(1),
    trusteeIndex: z.number().int().min(1),
    operationalPublicKey: hex0x(64),
    allowedIps: z.array(z.string().trim().min(1)).min(1),
  })).min(1),
})

export interface TallyControllerDeps {
  readonly factory: TallySessionFactory
  readonly wsRouter: WsSessionRouter
  readonly logger: Logger
}

export function createTallyController(deps: TallyControllerDeps) {
  return {
    async create(req: Request, res: Response): Promise<void> {
      try {
        const parsed = createTallySchema.safeParse(req.body)
        if (!parsed.success) {
          throw new InvalidRequestError(parsed.error.issues.map((i) => i.message).join('; '))
        }
        const body = parsed.data
        if (deps.wsRouter.getSession(body.tallyId)) {
          throw new CeremonyConflictError(`tally ${body.tallyId} already exists`)
        }

        const session = await deps.factory.create({
          tallyId: body.tallyId,
          portalElectionId: body.portalElectionId,
          protocolElectionId: body.protocolElectionId,
          ceremonyId: body.ceremonyId,
          threshold: body.threshold,
          candidateCount: body.candidateCount,
          maxVoters: body.maxVoters,
          chain: body.chain,
          contractAddress: body.contractAddress,
          tallyPublicKeyHex: body.tallyPublicKey,
          trustees: body.trustees,
        })
        deps.wsRouter.register(session)

        res.status(201).json({
          status: 'created',
          snapshot: session.snapshot(),
        })
      } catch (error) {
        writeError(res, error, deps.logger)
      }
    },

    get(req: Request, res: Response): void {
      try {
        const tallyId = req.params.tallyId
        const session = deps.wsRouter.getSession(tallyId) as TallySession | undefined
        if (!session || session.kind !== 'tally') {
          throw new CeremonyNotFoundError(tallyId)
        }
        res.status(200).json({
          snapshot: session.snapshot(),
          result: session.getResult(),
        })
      } catch (error) {
        writeError(res, error, deps.logger)
      }
    },

    delete(req: Request, res: Response): void {
      try {
        const tallyId = req.params.tallyId
        const session = deps.wsRouter.getSession(tallyId)
        if (!session || session.kind !== 'tally') {
          throw new CeremonyNotFoundError(tallyId)
        }
        if (!session.isTerminal()) {
          throw new CeremonyConflictError('refusing to unregister a non-terminal ceremony')
        }
        deps.wsRouter.unregister(tallyId)
        res.status(204).end()
      } catch (error) {
        writeError(res, error, deps.logger)
      }
    },
  }
}

function writeError(res: Response, error: unknown, logger: Logger): void {
  if (error instanceof RouterError) {
    res.status(error.httpStatus).json({ code: error.code, message: error.publicMessage })
    return
  }
  const message = error instanceof Error ? error.message : String(error)
  logger.error('unhandled controller error', { error: message })
  res.status(500).json({ code: 'INTERNAL_ERROR', message: 'internal error' })
}

import type { Request, Response } from 'express'
import { electionsService } from '../services/elections.service.js'
import { rolesService } from '../services/roles.service.js'
import { censusService } from '../services/census.service.js'
import { chainLogService } from '../services/chain-log.service.js'
import { batchMerklePaths } from '../services/elections/batch-merkle-paths.service.js'
import type { AuthenticatedRequest } from '../middleware/auth.middleware.js'
import type { ElectionRole } from '../types/index.js'

function param(req: Request, name: string): string {
  return req.params[name] as string
}

function authFrom(req: Request): AuthenticatedRequest {
  return req as AuthenticatedRequest
}

export class ElectionsController {
  async create(req: Request, res: Response) {
    const authReq = authFrom(req)
    const election = await electionsService.create(authReq.userId, {
      title: req.body.title,
      description: req.body.description,
      options: req.body.options,
      openTime: new Date(req.body.openTime),
      closeTime: new Date(req.body.closeTime),
      tier: req.body.tier ?? 'free',
      trusteesConfig: req.body.trusteesConfig,
      voterAccessConfig: req.body.voterAccessConfig,
    })
    res.status(201).json(election)
  }

  async getById(req: Request, res: Response) {
    const authReq = authFrom(req)
    const election = await electionsService.getByIdWithLiveCounters(
      param(req, 'id'),
      authReq.userId,
      authReq.userEmail,
    )
    res.json(election)
  }

  async update(req: Request, res: Response) {
    const authReq = authFrom(req)
    const election = await electionsService.update(param(req, 'id'), authReq.userId, {
      title: req.body.title,
      description: req.body.description,
      options: req.body.options,
      openTime: req.body.openTime ? new Date(req.body.openTime) : undefined,
      closeTime: req.body.closeTime ? new Date(req.body.closeTime) : undefined,
      voterAccessConfig: req.body.voterAccessConfig,
    })
    res.json(election)
  }

  async delete(req: Request, res: Response) {
    const authReq = authFrom(req)
    await electionsService.delete(param(req, 'id'), authReq.userId)
    res.status(204).send()
  }

  async archive(req: Request, res: Response) {
    const authReq = authFrom(req)
    await electionsService.archive(param(req, 'id'), authReq.userId)
    res.status(204).send()
  }

  // State transitions
  async openRegistration(req: Request, res: Response) {
    const authReq = authFrom(req)
    const election = await electionsService.openRegistration(param(req, 'id'), authReq.userId)
    res.json(election)
  }

  async open(req: Request, res: Response) {
    const authReq = authFrom(req)
    const election = await electionsService.open(param(req, 'id'), authReq.userId, authReq.userEmail)
    res.json(election)
  }

  async close(req: Request, res: Response) {
    const authReq = authFrom(req)
    const election = await electionsService.close(param(req, 'id'), authReq.userId)
    res.json(election)
  }

  async freezeCensus(req: Request, res: Response) {
    const authReq = authFrom(req)
    const election = await electionsService.freezeCensus(param(req, 'id'), authReq.userId, authReq.userEmail)
    res.json(election)
  }

  async getPublicBundle(req: Request, res: Response) {
    const bundle = await electionsService.getPublicBundleByAnyId(param(req, 'id'))
    res.json(bundle)
  }

  async batchMerklePaths(req: Request, res: Response) {
    const result = await batchMerklePaths(param(req, 'id'), req.body.indices as number[])
    res.json(result)
  }

  async getResults(req: Request, res: Response) {
    const results = await electionsService.getResults(param(req, 'id'))
    res.json(results)
  }

  async uploadCensus(req: Request, res: Response) {
    const authReq = authFrom(req)
    const result = await censusService.uploadElectionCensus(
      param(req, 'id'),
      authReq.userId,
      authReq.userEmail,
      req.body.csv,
    )

    res.status(201).json(result)
  }

  // Roles management
  async addRole(req: Request, res: Response) {
    const authReq = authFrom(req)
    const result = await rolesService.addRole(
      param(req, 'id'),
      authReq.userId,
      req.body.userId,
      req.body.role as ElectionRole,
    )
    res.status(201).json(result)
  }

  async removeRole(req: Request, res: Response) {
    const authReq = authFrom(req)
    await rolesService.removeRole(
      param(req, 'id'),
      authReq.userId,
      param(req, 'userId'),
      param(req, 'role') as ElectionRole,
    )
    res.status(204).send()
  }

  async getAdmins(req: Request, res: Response) {
    const authReq = authFrom(req)
    const admins = await rolesService.getUsersByRole(param(req, 'id'), authReq.userId, 'ADMIN')
    res.json(admins)
  }

  async getAuditors(req: Request, res: Response) {
    const authReq = authFrom(req)
    const auditors = await rolesService.getUsersByRole(param(req, 'id'), authReq.userId, 'AUDITOR')
    res.json(auditors)
  }

  async getVoters(req: Request, res: Response) {
    const authReq = authFrom(req)
    const voters = await rolesService.getUsersByRole(param(req, 'id'), authReq.userId, 'VOTER')
    res.json(voters)
  }

  async linkVote(req: Request, res: Response) {
    const authReq = authFrom(req)
    await rolesService.linkVoterParticipation(
      param(req, 'id'),
      authReq.userId,
      req.body.receiptHash,
    )
    res.json({ message: 'Vote participation linked successfully' })
  }

  async publishResults(req: Request, res: Response) {
    const authReq = authFrom(req)
    const election = await electionsService.publishResults(
      param(req, 'id'),
      authReq.userId,
    )
    res.json(election)
  }

  async getVoteStatus(req: Request, res: Response) {
    const nullifier = (req.query.nullifier ?? '') as string
    const result = await chainLogService.getVoteStatusByNullifier(param(req, 'id'), nullifier)
    res.json(result)
  }

}

export const electionsController = new ElectionsController()

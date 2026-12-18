import type { Request, Response } from 'express'
import { auditService } from '../services/audit.service.js'
import type { AuthenticatedRequest } from '../middleware/auth.middleware.js'

function callerFrom(req: Request): { userId: string; userEmail: string } {
  const auth = req as AuthenticatedRequest
  return { userId: auth.userId, userEmail: auth.userEmail }
}

function portalElectionId(req: Request): string {
  return (req.params as Record<string, string>).id
}

class AuditController {
  async listAuditable(req: Request, res: Response) {
    const { userId } = callerFrom(req)
    res.json(await auditService.listAuditable(userId))
  }

  async getOverview(req: Request, res: Response) {
    res.json(await auditService.getOverview(portalElectionId(req)))
  }

  async getRoster(req: Request, res: Response) {
    res.json(await auditService.getRoster(portalElectionId(req), callerFrom(req)))
  }

  async getRegistrations(req: Request, res: Response) {
    res.json(await auditService.getRegistrations(portalElectionId(req), callerFrom(req)))
  }

  async getCensus(req: Request, res: Response) {
    res.json(await auditService.getCensus(portalElectionId(req), callerFrom(req)))
  }

  async getTally(req: Request, res: Response) {
    res.json(await auditService.getTally(portalElectionId(req)))
  }

  async getChain(req: Request, res: Response) {
    res.json(await auditService.getChain(portalElectionId(req)))
  }

  async getChainLog(req: Request, res: Response) {
    res.json(await auditService.getChainLog(portalElectionId(req)))
  }

  async getBundle(req: Request, res: Response) {
    res.json(await auditService.getBundle(portalElectionId(req), callerFrom(req)))
  }
}

export const auditController = new AuditController()

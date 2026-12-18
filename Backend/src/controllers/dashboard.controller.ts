import type { Request, Response } from 'express'
import { dashboardService } from '../services/dashboard.service.js'
import type { AuthenticatedRequest } from '../middleware/auth.middleware.js'

export class DashboardController {
  async myElections(req: Request, res: Response) {
    const authReq = req as AuthenticatedRequest
    const data = await dashboardService.getMyElections(authReq.userId)
    res.json(data)
  }
}

export const dashboardController = new DashboardController()

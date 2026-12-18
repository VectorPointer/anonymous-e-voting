import type { Request, Response } from 'express'
import { authService } from '../services/auth.service.js'
import type { AuthenticatedRequest } from '../middleware/auth.middleware.js'

function extractMeta(req: Request) {
  return {
    ip: req.ip,
    userAgent: req.get('user-agent'),
  }
}

export class AuthController {
  async providers(_req: Request, res: Response) {
    const providers = authService.getProviders()
    res.json(providers)
  }

  async register(req: Request, res: Response) {
    const { email, password, name } = req.body
    const result = await authService.register(email, password, name, extractMeta(req))
    res.status(201).json(result)
  }

  async login(req: Request, res: Response) {
    const { email, password } = req.body
    const result = await authService.login(email, password, extractMeta(req))
    res.json(result)
  }

  async refresh(req: Request, res: Response) {
    const { refreshToken } = req.body
    const result = await authService.refresh(refreshToken, extractMeta(req))
    res.json(result)
  }

  async logout(req: Request, res: Response) {
    const authReq = req as AuthenticatedRequest
    await authService.logout(authReq.sessionId)
    res.json({ message: 'Logged out successfully' })
  }

  async me(req: Request, res: Response) {
    const authReq = req as AuthenticatedRequest
    const user = await authService.getMe(authReq.userId)
    res.json(user)
  }
}

export const authController = new AuthController()

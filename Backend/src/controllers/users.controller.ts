import type { Request, Response } from 'express'
import { usersService } from '../services/users.service.js'

export class UsersController {
  async search(req: Request, res: Response) {
    const query = String(req.query.q ?? '')
    const users = await usersService.search(query)
    res.json(users)
  }
}

export const usersController = new UsersController()

import { asc, ilike, or } from 'drizzle-orm'
import { db } from '../db/client.js'
import { users } from '../db/schema/index.js'

class UsersService {
  async search(query: string) {
    const normalized = query.trim()
    if (normalized.length < 2) {
      return []
    }

    const pattern = `%${normalized}%`

    return db
      .select({
        id: users.id,
        email: users.email,
        name: users.name,
      })
      .from(users)
      .where(
        or(
          ilike(users.email, pattern),
          ilike(users.name, pattern),
        ),
      )
      .orderBy(asc(users.email))
      .limit(10)
  }
}

export const usersService = new UsersService()

import { httpRequest } from './httpClient'
import { USER_ENDPOINTS } from './endpoints'
import { parsePlatformUserSummaries } from './parsers'
import type { Result } from '../lib/result'
import type { ApiError } from './httpClient'
import type { PlatformUserSummary } from '../types'

export function searchPlatformUsers(query: string): Promise<Result<PlatformUserSummary[], ApiError>>
{
  return httpRequest<PlatformUserSummary[]>({
    path: USER_ENDPOINTS.search(query),
    parse: parsePlatformUserSummaries,
  })
}

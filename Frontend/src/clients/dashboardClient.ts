import { httpRequest } from './httpClient'
import { DASHBOARD_ENDPOINTS } from './endpoints'
import { parseDashboardResponse } from './parsers'
import type { Result } from '../lib/result'
import type { ApiError } from './httpClient'
import type { DashboardResponse } from '../types'

export function getMyElections(): Promise<Result<DashboardResponse, ApiError>>
{
  return httpRequest<DashboardResponse>({
    path: DASHBOARD_ENDPOINTS.myElections,
    parse: parseDashboardResponse,
  })
}

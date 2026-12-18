import { useQuery } from '@tanstack/react-query'
import { loadDashboardSnapshot, refreshIntervalMs, type DashboardConfig } from '../lib/dashboard'

export function useAuditSnapshot(config: DashboardConfig) {
  return useQuery({
    queryKey: ['audit-snapshot', config],
    queryFn: () => loadDashboardSnapshot(config),
    refetchInterval: refreshIntervalMs(),
  })
}

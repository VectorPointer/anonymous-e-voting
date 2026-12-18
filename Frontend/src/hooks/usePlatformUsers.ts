import { useQuery } from '@tanstack/react-query'
import * as usersClient from '../clients/usersClient'
import { QUERY_KEYS } from './query-keys'

async function fetchPlatformUsers(query: string)
{
  const result = await usersClient.searchPlatformUsers(query)
  if (!result.ok)
  {
    throw new Error(result.error.message)
  }
  return result.value
}

export function usePlatformUsers(query: string, enabled: boolean)
{
  const normalized = query.trim()

  return useQuery({
    queryKey: QUERY_KEYS.platformUsers(normalized),
    queryFn: () => fetchPlatformUsers(normalized),
    enabled: enabled && normalized.length >= 2,
    staleTime: 30_000,
  })
}

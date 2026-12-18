import { useQuery } from '@tanstack/react-query'
import * as authClient from '../clients/authClient'
import { QUERY_KEYS } from './query-keys'

async function fetchAuthProviders()
{
  const result = await authClient.getProviders()
  if (!result.ok)
  {
    throw new Error(result.error.message)
  }
  return result.value
}

export function useAuthProviders()
{
  return useQuery({
    queryKey: QUERY_KEYS.authProviders,
    queryFn: fetchAuthProviders,
    staleTime: 5 * 60_000,
  })
}

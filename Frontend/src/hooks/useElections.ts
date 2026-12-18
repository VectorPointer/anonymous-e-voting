import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import * as dashboardClient from '../clients/dashboardClient'
import * as electionsClient from '../clients/electionsClient'
import { QUERY_KEYS } from './query-keys'
import type {
  AdminElectionSummary,
  CreateElectionInput,
  DashboardResponse,
  Election,
  ElectionRole,
  RoleUser,
} from '../types'

// ──────────────────────────────────────────────────────────
// Shared query functions — unwrap Result<T> for TanStack Query
// ──────────────────────────────────────────────────────────

async function fetchMyElections()
{
  const result = await dashboardClient.getMyElections()
  if (!result.ok)
  {
    throw new Error(result.error.message)
  }
  return result.value
}

async function fetchElection(id: string)
{
  const result = await electionsClient.getElection(id)
  if (!result.ok)
  {
    throw new Error(result.error.message)
  }
  return result.value
}

async function fetchElectionAdmins(id: string)
{
  const result = await electionsClient.getElectionAdmins(id)
  if (!result.ok)
  {
    throw new Error(result.error.message)
  }
  return result.value
}

async function fetchElectionAuditors(id: string)
{
  const result = await electionsClient.getElectionAuditors(id)
  if (!result.ok)
  {
    throw new Error(result.error.message)
  }
  return result.value
}

async function fetchElectionVoters(id: string)
{
  const result = await electionsClient.getElectionVoters(id)
  if (!result.ok)
  {
    throw new Error(result.error.message)
  }
  return result.value
}

async function fetchElectionResults(id: string)
{
  const result = await electionsClient.getElectionResults(id)
  if (!result.ok)
  {
    throw new Error(result.error.message)
  }
  return result.value
}

// ──────────────────────────────────────────────────────────
// Hooks — useMyElections
// ──────────────────────────────────────────────────────────

export function useMyElections(enabled: boolean)
{
  return useQuery({
    queryKey: QUERY_KEYS.myElections,
    queryFn: fetchMyElections,
    enabled,
  })
}

// ──────────────────────────────────────────────────────────
// Hooks — useElection
// ──────────────────────────────────────────────────────────

export function useElection(id: string | undefined, enabled: boolean)
{
  return useQuery({
    queryKey: QUERY_KEYS.election(id ?? ''),
    queryFn: () => fetchElection(id!),
    enabled: enabled && !!id,
    refetchInterval: (query) => {
      const election = query.state.data as Election | undefined
      if (!election) return false
      // Poll while the election is still materialising: backend
      // downgrades state to CONFIGURING while the relayer/contract/RPC
      // are not ready yet, and to SCHEDULED when we are before the open
      // window. Polling keeps the UI honest without a manual refresh.
      if (election.effectiveState === 'CONFIGURING') return 3000
      if (election.effectiveState === 'SCHEDULED') return 10000
      if (election.effectiveState === 'REGISTRATION') return 10000
      if (election.artifactsConfig?.status === 'pending') return 3000
      return false
    },
  })
}

// ──────────────────────────────────────────────────────────
// Hooks — useElectionTeam (admins, auditors, voters)
// ──────────────────────────────────────────────────────────

export function useElectionAdmins(id: string | undefined, enabled: boolean)
{
  return useQuery({
    queryKey: QUERY_KEYS.electionAdmins(id ?? ''),
    queryFn: () => fetchElectionAdmins(id!),
    enabled: enabled && !!id,
  })
}

export function useElectionAuditors(id: string | undefined, enabled: boolean)
{
  return useQuery({
    queryKey: QUERY_KEYS.electionAuditors(id ?? ''),
    queryFn: () => fetchElectionAuditors(id!),
    enabled: enabled && !!id,
  })
}

export function useElectionVoters(id: string | undefined, enabled: boolean)
{
  return useQuery({
    queryKey: QUERY_KEYS.electionVoters(id ?? ''),
    queryFn: () => fetchElectionVoters(id!),
    enabled: enabled && !!id,
  })
}

// ──────────────────────────────────────────────────────────
// Hooks — useElectionResults
// ──────────────────────────────────────────────────────────

export function useElectionResults(id: string | undefined, enabled: boolean)
{
  return useQuery({
    queryKey: QUERY_KEYS.electionResults(id ?? ''),
    queryFn: () => fetchElectionResults(id!),
    enabled: enabled && !!id,
  })
}

// ──────────────────────────────────────────────────────────
// Hooks — useElectionAccess (checks admin/auditor access)
// ──────────────────────────────────────────────────────────

export function useElectionAccess(electionId: string | undefined, role: 'admin' | 'auditor', enabled: boolean)
{
  const myElections = useMyElections(enabled)

  const hasAccess = (() =>
  {
    if (!myElections.data || !electionId)
    {
      return false
    }

    if (role === 'admin')
    {
      return myElections.data.asAdmin.some((e) => e.portalElectionId === electionId)
    }

    // Auditors can also access if they are admins
    return (
      myElections.data.asAuditor.some((e) => e.portalElectionId === electionId)
      || myElections.data.asAdmin.some((e) => e.portalElectionId === electionId)
    )
  })()

  const isResolvingAccess = enabled
    && !!electionId
    && (myElections.isLoading || (myElections.isFetching && !hasAccess))

  return {
    ...myElections,
    hasAccess,
    isResolvingAccess,
  }
}

// ──────────────────────────────────────────────────────────
// Hooks — useElectionMutations (CRUD + transitions)
// ──────────────────────────────────────────────────────────

export function useElectionMutations(electionId: string | undefined)
{
  const queryClient = useQueryClient()

  function buildAdminSummary(election: Election): AdminElectionSummary
  {
    return {
      portalElectionId: election.portalElectionId,
      title: election.title,
      description: election.description,
      state: election.state,
      tier: election.tier,
      options: election.options,
      openTime: election.openTime,
      closeTime: election.closeTime,
      votesCount: election.votesCount,
      rosterCount: election.rosterCount,
      registeredVotersCount: election.registeredVotersCount,
      createdAt: election.createdAt,
      isCreator: true,
      paymentStatus: election.tier === 'premium' ? 'pending' : null,
    }
  }

  function upsertCreatedElectionInDashboardCache(election: Election)
  {
    queryClient.setQueryData<DashboardResponse>(QUERY_KEYS.myElections, (current) => {
      const nextAdmin = buildAdminSummary(election)
      const base = current ?? { asAdmin: [], asVoter: [], asAuditor: [] }
      const withoutCurrentElection = base.asAdmin.filter((entry) => entry.portalElectionId !== election.portalElectionId)

      return {
        ...base,
        asAdmin: [nextAdmin, ...withoutCurrentElection]
          .sort((left, right) => right.createdAt.localeCompare(left.createdAt)),
      }
    })

    queryClient.setQueryData<Election>(QUERY_KEYS.election(election.portalElectionId), election)
  }

  function roleQueryKey(role: ElectionRole)
  {
    if (!electionId)
    {
      return null
    }

    if (role === 'ADMIN')
    {
      return QUERY_KEYS.electionAdmins(electionId)
    }

    if (role === 'AUDITOR')
    {
      return QUERY_KEYS.electionAuditors(electionId)
    }

    return QUERY_KEYS.electionVoters(electionId)
  }

  function upsertRoleUserInCache(user: RoleUser)
  {
    const queryKey = roleQueryKey(user.role)
    if (!queryKey)
    {
      return
    }

    queryClient.setQueryData<RoleUser[]>(queryKey, (current = []) =>
    {
      const withoutPrevious = current.filter((entry) => !(entry.userId === user.userId && entry.role === user.role))
      return [...withoutPrevious, user].sort((a, b) => a.email.localeCompare(b.email))
    })
  }

  function removeRoleUserFromCache(userId: string, role: ElectionRole)
  {
    const queryKey = roleQueryKey(role)
    if (!queryKey)
    {
      return
    }

    queryClient.setQueryData<RoleUser[]>(queryKey, (current = []) =>
      current.filter((entry) => !(entry.userId === userId && entry.role === role)))
  }

  // 1.1. Helper to invalidate common election queries
  function invalidateElection()
  {
    void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.myElections })
    if (electionId)
    {
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.election(electionId) })
    }
  }

  function removeElectionFromDashboardCache(portalElectionId: string)
  {
    queryClient.setQueryData<DashboardResponse>(QUERY_KEYS.myElections, (current) =>
      current
        ? {
          ...current,
          asAdmin: current.asAdmin.filter((entry) => entry.portalElectionId !== portalElectionId),
          asVoter: current.asVoter.filter((entry) => entry.portalElectionId !== portalElectionId),
          asAuditor: current.asAuditor.filter((entry) => entry.portalElectionId !== portalElectionId),
        }
        : current)
  }

  function invalidateRoles()
  {
    if (!electionId)
    {
      return
    }
    void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.electionAdmins(electionId) })
    void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.electionAuditors(electionId) })
    void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.electionVoters(electionId) })
    void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.myElections })
  }

  // 2.1. Create election
  const createMutation = useMutation({
    mutationFn: async (input: CreateElectionInput) =>
    {
      const result = await electionsClient.createElection(input)
      if (!result.ok)
      {
        throw new Error(result.error.message)
      }
      return result.value
    },
    onSuccess: (election) =>
    {
      upsertCreatedElectionInDashboardCache(election)
      invalidateElection()
    },
  })

  // 2.2. Update election
  const updateMutation = useMutation({
    mutationFn: async (input: Partial<CreateElectionInput>) =>
    {
      const result = await electionsClient.updateElection(electionId!, input)
      if (!result.ok)
      {
        throw new Error(result.error.message)
      }
      return result.value
    },
    onSuccess: () => invalidateElection(),
  })

  // 2.3. Archive election
  const archiveMutation = useMutation({
    mutationFn: async () =>
    {
      const result = await electionsClient.archiveElection(electionId!)
      if (!result.ok)
      {
        throw new Error(result.error.message)
      }
    },
    onSuccess: () =>
    {
      if (electionId)
      {
        removeElectionFromDashboardCache(electionId)
        queryClient.removeQueries({ queryKey: QUERY_KEYS.election(electionId) })
      }
      invalidateElection()
    },
  })

  // 2.4. State transitions
  const transitionMutation = useMutation({
    mutationFn: async (action: 'open-registration' | 'open' | 'close') =>
    {
      const fn =
        action === 'open-registration'
          ? electionsClient.openRegistration
          : action === 'open'
            ? electionsClient.openElection
            : electionsClient.closeElection

      const result = await fn(electionId!)
      if (!result.ok)
      {
        throw new Error(result.error.message)
      }
      return result.value
    },
    onSuccess: () => invalidateElection(),
  })

  // 2.4b. Freeze census (build Merkle tree + snapshot)
  const freezeCensusMutation = useMutation({
    mutationFn: async () =>
    {
      const result = await electionsClient.freezeElectionCensus(electionId!)
      if (!result.ok)
      {
        throw new Error(result.error.message)
      }
      return result.value
    },
    onSuccess: () => invalidateElection(),
  })

  // 2.5. Add role
  const addRoleMutation = useMutation({
    mutationFn: async ({ userId, role }: { userId: string; role: ElectionRole }) =>
    {
      const result = await electionsClient.addRole(electionId!, userId, role)
      if (!result.ok)
      {
        throw new Error(result.error.message)
      }
      return result.value
    },
    onSuccess: (user) =>
    {
      upsertRoleUserInCache(user)
      invalidateRoles()
    },
  })

  // 2.6. Remove role
  const removeRoleMutation = useMutation({
    mutationFn: async ({ userId, role }: { userId: string; role: ElectionRole }) =>
    {
      const result = await electionsClient.removeRole(electionId!, userId, role)
      if (!result.ok)
      {
        throw new Error(result.error.message)
      }
    },
    onSuccess: (_value, variables) =>
    {
      removeRoleUserFromCache(variables.userId, variables.role)
      invalidateRoles()
    },
  })

  // 2.7. Publish results
  const publishResultsMutation = useMutation({
    mutationFn: async () =>
    {
      const result = await electionsClient.publishElectionResults(electionId!)
      if (!result.ok)
      {
        throw new Error(result.error.message)
      }
      return result.value
    },
    onSuccess: () =>
    {
      invalidateElection()
      if (electionId)
      {
        void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.electionResults(electionId) })
      }
    },
  })

  const uploadRosterMutation = useMutation({
    mutationFn: async (file: File) =>
    {
      const csv = await file.text()
      const result = await electionsClient.uploadElectionCensus(electionId!, csv)
      if (!result.ok)
      {
        throw new Error(result.error.message)
      }

      return result.value
    },
    onSuccess: (value) =>
    {
      if (electionId)
      {
        void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.election(electionId) })
        queryClient.setQueryData<Election | undefined>(QUERY_KEYS.election(electionId), (current) =>
          current
            ? {
              ...current,
              rosterCount: value.inserted,
            }
            : current)
      }
    },
  })

  return {
    createMutation,
    updateMutation,
    archiveMutation,
    transitionMutation,
    freezeCensusMutation,
    addRoleMutation,
    removeRoleMutation,
    publishResultsMutation,
    uploadRosterMutation,
  }
}

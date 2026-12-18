import { useMemo, useState } from 'react'
import { Button, RoleList, Section } from '../../../../components'
import {
  useElectionAdmins,
  useElectionAuditors,
  useElectionMutations,
  usePlatformUsers,
} from '../../../../hooks'
import type { ElectionRole, PlatformUserSummary } from '../../../../types'

type Mutations = ReturnType<typeof useElectionMutations>

const ROLE_LABELS: Record<ElectionRole, string> = {
  ADMIN: 'Manager',
  AUDITOR: 'Auditor',
  VOTER: 'Voter',
}

interface Props {
  electionId: string
  mutations: Mutations
}

export function AdminTeamTab({ electionId, mutations }: Props)
{
  const adminsQuery = useElectionAdmins(electionId, true)
  const auditorsQuery = useElectionAuditors(electionId, true)

  const [showAddRole, setShowAddRole] = useState(false)
  const [addRoleType, setAddRoleType] = useState<Exclude<ElectionRole, 'VOTER'>>('AUDITOR')
  const [userQuery, setUserQuery] = useState('')
  const [selectedUser, setSelectedUser] = useState<PlatformUserSummary | null>(null)

  const userSearchQuery = usePlatformUsers(userQuery, showAddRole)

  const teamUsers = useMemo(
    () => [...(adminsQuery.data ?? []), ...(auditorsQuery.data ?? [])],
    [adminsQuery.data, auditorsQuery.data],
  )

  function resetForm()
  {
    setUserQuery('')
    setSelectedUser(null)
    setShowAddRole(false)
  }

  return (
    <Section title="Team">
      <div className="space-y-6">
        <RoleList
          title="Managers"
          users={adminsQuery.data}
          onRemove={(user) => mutations.removeRoleMutation.mutate({ userId: user.userId, role: 'ADMIN' })}
          emptyMessage="No managers assigned"
        />

        <RoleList
          title="Auditors"
          users={auditorsQuery.data}
          onRemove={(user) => mutations.removeRoleMutation.mutate({ userId: user.userId, role: 'AUDITOR' })}
          emptyMessage="No auditors assigned"
        />

        {!showAddRole ? (
          <button
            onClick={() => setShowAddRole(true)}
            className="text-sm text-zinc-500 transition-colors hover:text-white"
          >
            + Add registered ISEGO user
          </button>
        ) : (
          <form
            onSubmit={(event) => {
              event.preventDefault()
              if (!selectedUser) return
              mutations.addRoleMutation.mutate(
                { userId: selectedUser.id, role: addRoleType },
                { onSuccess: resetForm },
              )
            }}
            className="space-y-3"
          >
            <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto]">
              <div className="space-y-2">
                <input
                  type="text"
                  placeholder="Search registered ISEGO user"
                  value={selectedUser ? selectedUser.email : userQuery}
                  onChange={(event) => {
                    setUserQuery(event.target.value)
                    setSelectedUser(null)
                  }}
                  className="w-full rounded-xl border border-white/10 bg-[#0b0b0c] px-3.5 py-2.5 text-sm text-white placeholder-zinc-600 transition-colors focus:border-white/30 focus:outline-none"
                />

                {selectedUser ? (
                  <p className="text-xs text-zinc-500">
                    Selected: <span className="text-zinc-300">{selectedUser.email}</span>
                    {selectedUser.name ? ` · ${selectedUser.name}` : ''}
                  </p>
                ) : (
                  <p className="text-xs text-zinc-600">
                    Only registered ISEGO users can be added as managers or auditors.
                  </p>
                )}
              </div>

              <select
                value={addRoleType}
                onChange={(event) => setAddRoleType(event.target.value as Exclude<ElectionRole, 'VOTER'>)}
                className="rounded-xl border border-white/10 bg-[#0b0b0c] px-3 py-2 text-sm text-white focus:border-white/30 focus:outline-none"
              >
                <option value="AUDITOR">Auditor</option>
                <option value="ADMIN">Manager</option>
              </select>

              <div className="flex gap-2">
                <Button
                  type="submit"
                  disabled={!selectedUser}
                  isLoading={mutations.addRoleMutation.isPending}
                  loadingText="Adding..."
                >
                  Add
                </Button>
                <Button type="button" variant="secondary" onClick={resetForm}>
                  Cancel
                </Button>
              </div>
            </div>

            {!selectedUser && userQuery.trim().length >= 2 && (
              <div className="rounded-xl border border-white/8 bg-[#0b0b0c] p-2">
                {userSearchQuery.isLoading && (
                  <p className="px-2 py-1 text-sm text-zinc-500">Searching users...</p>
                )}

                {userSearchQuery.error && (
                  <p className="px-2 py-1 text-sm text-red-300">
                    {userSearchQuery.error instanceof Error ? userSearchQuery.error.message : 'Failed to search users'}
                  </p>
                )}

                {!userSearchQuery.isLoading && !userSearchQuery.error && (
                  userSearchQuery.data && userSearchQuery.data.length > 0 ? (
                    <div className="space-y-1">
                      {userSearchQuery.data.map((user) => {
                        const existingRoles = teamUsers
                          .filter((entry) => entry.userId === user.id)
                          .map((entry) => ROLE_LABELS[entry.role])
                          .join(', ')

                        return (
                          <button
                            key={user.id}
                            type="button"
                            onClick={() => setSelectedUser(user)}
                            className="flex w-full items-start justify-between gap-3 rounded-lg px-3 py-2 text-left transition-colors hover:bg-white/5"
                          >
                            <div className="min-w-0">
                              <p className="break-all text-sm text-white">{user.email}</p>
                              <p className="text-xs text-zinc-500">
                                {user.name || 'No display name'}
                                {existingRoles ? ` · Current roles: ${existingRoles}` : ''}
                              </p>
                            </div>
                          </button>
                        )
                      })}
                    </div>
                  ) : (
                    <p className="px-2 py-1 text-sm text-zinc-500">No registered ISEGO users match that search.</p>
                  )
                )}
              </div>
            )}
          </form>
        )}
      </div>
    </Section>
  )
}

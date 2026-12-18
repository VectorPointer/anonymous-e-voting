// ──────────────────────────────────────────────────────────
// Query key constants — centralized cache key management
// ──────────────────────────────────────────────────────────

export const QUERY_KEYS =
{
  authProviders: ['auth-providers'] as const,
  platformUsers: (query: string) => ['platform-users', query] as const,
  myElections: ['my-elections'] as const,
  election: (id: string) => ['election', id] as const,
  electionAdmins: (id: string) => ['election-admins', id] as const,
  electionAuditors: (id: string) => ['election-auditors', id] as const,
  electionVoters: (id: string) => ['election-voters', id] as const,
  electionResults: (id: string) => ['election-results', id] as const,
} as const

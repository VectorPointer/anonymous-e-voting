function encodeId(value: string): string
{
  return encodeURIComponent(value)
}

export const AUTH_ENDPOINTS = {
  providers: '/api/auth/providers',
  login: '/api/auth/login',
  register: '/api/auth/register',
  refresh: '/api/auth/refresh',
  logout: '/api/auth/logout',
  me: '/api/auth/me',
} as const

export const USER_ENDPOINTS = {
  search: (query: string) => `/api/users/search?q=${encodeURIComponent(query)}`,
} as const

export const DASHBOARD_ENDPOINTS = {
  myElections: '/api/dashboard/my-elections',
} as const

export const ELECTION_ENDPOINTS = {
  base: '/api/elections',
  byId: (id: string) => `/api/elections/${encodeId(id)}`,
  publicBundle: (id: string) => `/api/elections/${encodeId(id)}/public-bundle`,
  batchMerklePaths: (id: string) => `/api/elections/${encodeId(id)}/census/batch-merkle-paths`,
  voteStatus: (id: string, nullifier: string) =>
    `/api/elections/${encodeId(id)}/vote-status?nullifier=${encodeURIComponent(nullifier)}`,
  results: (id: string) => `/api/elections/${encodeId(id)}/results`,
  censusUpload: (id: string) => `/api/elections/${encodeId(id)}/census`,
  archive: (id: string) => `/api/elections/${encodeId(id)}/archive`,
  openRegistration: (id: string) => `/api/elections/${encodeId(id)}/open-registration`,
  freezeCensus: (id: string) => `/api/elections/${encodeId(id)}/freeze-census`,
  open: (id: string) => `/api/elections/${encodeId(id)}/open`,
  close: (id: string) => `/api/elections/${encodeId(id)}/close`,
  roles: (id: string) => `/api/elections/${encodeId(id)}/roles`,
  role: (id: string, userId: string, role: string) =>
    `/api/elections/${encodeId(id)}/roles/${encodeId(userId)}/${encodeId(role)}`,
  admins: (id: string) => `/api/elections/${encodeId(id)}/admins`,
  auditors: (id: string) => `/api/elections/${encodeId(id)}/auditors`,
  voters: (id: string) => `/api/elections/${encodeId(id)}/voters`,
  publishResults: (id: string) => `/api/elections/${encodeId(id)}/publish-results`,
} as const

export const AUDIT_ENDPOINTS = {
  census: (id: string) => `/api/elections/${encodeId(id)}/audit/census`,
  roster: (id: string) => `/api/elections/${encodeId(id)}/audit/roster`,
  chainLog: (id: string) => `/api/elections/${encodeId(id)}/audit/chain-log`,
} as const

// ──────────────────────────────────────────────────────────
// CA module endpoints — served by the Certificate Authority,
// a separate service (VITE_CA_URL). These do NOT hit the
// platform backend. Paths are relative to the CA base URL.
// ──────────────────────────────────────────────────────────

export const CA_ENDPOINTS = {
  /** Validate election-specific registration credentials before generating the secret locally. */
  registrationAccess: (id: string) => `/api/elections/${encodeId(id)}/registration-access`,
  /** Register a commitment (Merkle leaf) for an authenticated voter. */
  registerCommitment: (id: string) => `/api/elections/${encodeId(id)}/register`,
} as const

/**
 * Barrel export for all PLATFORM backend clients.
 *
 * CA module operations (voter auth, commitment registration)
 * are intentionally excluded — use caClient.ts directly for those.
 */
export * from './authClient'
export * from './dashboardClient'
export * from './electionsClient'

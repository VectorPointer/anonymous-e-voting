import { createContext, useContext } from 'react'
import type { AuditableElection } from './auditApi'

export interface SelectionContextValue {
  sessionEmail: string
  election: AuditableElection
  backToDashboard: () => void
  signOut: () => void
}

export const SelectionContext = createContext<SelectionContextValue | null>(null)

export function useSelection(): SelectionContextValue {
  const ctx = useContext(SelectionContext)
  if (!ctx) throw new Error('useSelection used outside SelectionContext')
  return ctx
}

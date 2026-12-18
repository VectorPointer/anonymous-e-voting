import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  fetchAuditableElections,
  getRequestedElectionId,
  setRequestedElectionId,
  setSelectedElectionId,
  type AuditableElectionWorkspace,
  type AuditableElection,
} from './lib/auditApi'
import { SelectionContext } from './lib/selectionContext'
import { AuditDashboardPage } from './pages/AuditDashboardPage'
import { ElectionSelectorPage } from './pages/ElectionSelectorPage'
import { LoginPage } from './pages/LoginPage'
import {
  UnauthorizedError,
  getStoredSession,
  initializeSession,
  login,
  logout,
  refreshSession,
  type AuditSession,
} from './lib/auth'
import { Spinner } from '@isego/ui'

type View = 'booting' | 'auth' | 'select' | 'ready'

export function App() {
  const [session, setSession] = useState<AuditSession | null>(() => getStoredSession())
  const [elections, setElections] = useState<AuditableElection[]>([])
  const [hiddenCount, setHiddenCount] = useState(0)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [view, setView] = useState<View>(session ? 'booting' : 'auth')
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const applyWorkspace = useCallback((workspace: AuditableElectionWorkspace) => {
    setElections(workspace.elections)
    setHiddenCount(workspace.hiddenCount)

    const requested = getRequestedElectionId()
    const match = requested ? workspace.elections.find((election) => election.portalElectionId === requested) : null

    if (match) {
      setSelectedId(match.portalElectionId)
      setSelectedElectionId(match.portalElectionId)
      setRequestedElectionId(match.portalElectionId)
      setView('ready')
      return
    }

    setSelectedId(null)
    setSelectedElectionId(null)
    if (workspace.elections.length === 0) {
      setRequestedElectionId(null)
    }
    setView('select')
  }, [])

  const clearWorkspace = useCallback(() => {
    setElections([])
    setHiddenCount(0)
    setSelectedId(null)
    setSelectedElectionId(null)
    setRequestedElectionId(null)
  }, [])

  const loadWorkspace = useCallback(async (activeSession: AuditSession) => {
    setIsLoading(true)
    setError(null)

    try {
      const workspace = await fetchAuditableElections(activeSession.accessToken)
      applyWorkspace(workspace)
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        const refreshed = await refreshSession()
        if (refreshed) {
          setSession(refreshed)

          try {
            const workspace = await fetchAuditableElections(refreshed.accessToken)
            applyWorkspace(workspace)
            return
          } catch (refreshError) {
            clearWorkspace()
            setView('select')
            setError(refreshError instanceof Error ? refreshError.message : 'Failed to load auditor elections.')
            return
          }
        }

        clearWorkspace()
        setSession(null)
        setView('auth')
        setError('Your session has expired. Sign in again.')
        return
      }

      clearWorkspace()
      setView('select')
      setError(err instanceof Error ? err.message : 'Failed to load auditor elections.')
    } finally {
      setIsLoading(false)
    }
  }, [applyWorkspace, clearWorkspace])

  useEffect(() => {
    if (view !== 'booting') {
      return
    }

    let cancelled = false

    void (async () => {
      try {
        const restored = await initializeSession()
        if (cancelled) {
          return
        }

        if (!restored) {
          setSession(null)
          setView('auth')
          return
        }

        setSession(restored)
        await loadWorkspace(restored)
      } catch (err) {
        if (cancelled) {
          return
        }

        clearWorkspace()
        setSession(null)
        setView('auth')
        setError(err instanceof Error ? err.message : 'Could not restore the audit session.')
      }
    })()

    return () => {
      cancelled = true
    }
  }, [clearWorkspace, loadWorkspace, view])

  useEffect(() => {
    if (!session || view !== 'select') {
      return
    }

    const intervalId = window.setInterval(() => {
      if (!isLoading) {
        void loadWorkspace(session)
      }
    }, 10_000)

    return () => {
      window.clearInterval(intervalId)
    }
  }, [isLoading, loadWorkspace, session, view])

  const handleLogin = useCallback((email: string, password: string) => {
    setIsLoading(true)
    setError(null)

    void (async () => {
      try {
        const nextSession = await login(email, password)
        setSession(nextSession)
        await loadWorkspace(nextSession)
      } catch (err) {
        clearWorkspace()
        setSession(null)
        setView('auth')
        setError(err instanceof Error ? err.message : 'Sign in failed.')
        setIsLoading(false)
      }
    })()
  }, [clearWorkspace, loadWorkspace])

  const handleSelect = useCallback((election: AuditableElection) => {
    setSelectedElectionId(election.portalElectionId)
    setRequestedElectionId(election.portalElectionId)
    setSelectedId(election.portalElectionId)
    setView('ready')
  }, [])

  const handleSignOut = useCallback(() => {
    void (async () => {
      const currentSession = session
      clearWorkspace()
      setSession(null)
      setView('auth')
      setError(null)
      await logout(currentSession)
    })()
  }, [clearWorkspace, session])

  const handleBackToDashboard = useCallback(() => {
    setSelectedElectionId(null)
    setRequestedElectionId(null)
    setSelectedId(null)
    setView('select')
  }, [])

  const handleRetry = useCallback(() => {
    if (!session) {
      return
    }

    void loadWorkspace(session)
  }, [loadWorkspace, session])

  const selectedElection = useMemo(
    () => elections.find((e) => e.portalElectionId === selectedId) ?? null,
    [elections, selectedId],
  )

  if (view === 'booting') {
    return <Spinner text="Restoring your audit workspace..." />
  }

  if (!session) {
    return <LoginPage onSubmit={handleLogin} error={error} isLoading={isLoading} />
  }

  if (view === 'select' || !selectedElection) {
    return (
      <ElectionSelectorPage
        sessionEmail={session.email}
        elections={elections}
        hiddenCount={hiddenCount}
        isLoading={isLoading}
        error={error}
        onSelect={handleSelect}
        onSignOut={handleSignOut}
        onRetry={handleRetry}
      />
    )
  }

  return (
    <SelectionContext.Provider
      value={{
        sessionEmail: session.email,
        election: selectedElection,
        backToDashboard: handleBackToDashboard,
        signOut: handleSignOut,
      }}
    >
      <AuditDashboardPage />
    </SelectionContext.Provider>
  )
}

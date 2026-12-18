import { create } from 'zustand'
import * as auth from '../lib/auth'
import type { AuthSession } from '../lib/auth'

interface SessionStore {
  session: AuthSession | null
  isLoading: boolean
  isReady: boolean
  error: string | null

  initialize: () => Promise<void>
  login: (email: string, password: string) => Promise<void>
  register: (email: string, password: string, name?: string) => Promise<void>
  refresh: () => Promise<void>
  logout: () => Promise<void>
  clearError: () => void
}

export const useSessionStore = create<SessionStore>((set) => ({
  session: null,
  isLoading: false,
  isReady: false,
  error: null,

  async initialize() {
    set({ isLoading: true, error: null })
    try {
      const session = await auth.initializeSession()
      set({ session, isLoading: false, isReady: true })
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Session initialization failed'
      set({ session: null, isLoading: false, isReady: true, error: message })
    }
  },

  async login(email, password) {
    set({ isLoading: true, error: null })
    try {
      const session = await auth.login(email, password)
      set({ session, isLoading: false, isReady: true })
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Login failed'
      set({ isLoading: false, isReady: true, error: message })
    }
  },

  async register(email, password, name) {
    set({ isLoading: true, error: null })
    try {
      const session = await auth.register(email, password, name)
      set({ session, isLoading: false, isReady: true })
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Registration failed'
      set({ isLoading: false, isReady: true, error: message })
    }
  },

  async refresh() {
    try {
      const session = await auth.refreshSession()
      if (!session) {
        set({ session: null, isReady: true })
      } else {
        set({ session, isReady: true })
      }
    } catch {
      set({ session: null, isReady: true })
    }
  },

  async logout() {
    set({ isLoading: true, error: null })
    try {
      await auth.logout()
      set({ session: null, isLoading: false, isReady: true, error: null })
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Logout failed'
      set({ session: null, isLoading: false, isReady: true, error: message })
    }
  },

  clearError() {
    set({ error: null })
  },
}))

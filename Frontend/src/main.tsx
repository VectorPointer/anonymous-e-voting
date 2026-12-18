import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import './index.css'
import { router } from './router'
import { useSessionStore } from './store/sessionStore'
import { setOnUnauthorized } from './clients/httpClient'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 2,
      retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 10_000),
      staleTime: 30_000,
      refetchOnWindowFocus: false,
    },
    mutations: {
      retry: 0,
    },
  },
})

// Wire 401 interceptor: on unauthorized, refresh ISEGO session token
setOnUnauthorized(async () =>
{
  const store = useSessionStore.getState()
  await store.refresh()
  const refreshed = useSessionStore.getState().session
  return refreshed?.accessToken ?? null
})

void useSessionStore.getState().initialize()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
)

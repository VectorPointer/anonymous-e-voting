import { createBrowserRouter } from 'react-router-dom'
import {
  LandingPage,
  LoginPage,
  RegisterPage,
  NotFoundPage,
} from './pages'
import {
  ElectionGatePage,
  RegisterPage as VoterRegisterPage,
  MerklePathPage,
  VotePage,
  VerifyPage,
} from './pages/voter'
import {
  AdminDashboardPage,
  AdminCreateElectionPage,
  AdminElectionPage,
} from './pages/admin'
import {
  AuditorDashboardPage,
  AuditorElectionPage,
} from './pages/auditor'
import { APP_ROUTES } from './lib/routes'
import { DevVoterInjectPage } from './pages/dev/DevVoterInjectPage'
import { DevAdminInjectPage } from './pages/dev/DevAdminInjectPage'

export const router = createBrowserRouter([
  { path: APP_ROUTES.home, element: <LandingPage /> },
  { path: APP_ROUTES.login, element: <LoginPage /> },
  { path: APP_ROUTES.register, element: <RegisterPage /> },

  // Voter routes
  { path: '/e/:electionId', element: <ElectionGatePage /> },
  { path: '/e/:electionId/register', element: <VoterRegisterPage /> },
  { path: '/e/:electionId/path', element: <MerklePathPage /> },
  { path: '/e/:electionId/vote', element: <VotePage /> },
  { path: '/e/:electionId/verify', element: <VerifyPage /> },

  // Dashboard (unified — shows all roles)
  { path: APP_ROUTES.dashboard, element: <AdminDashboardPage /> },
  { path: APP_ROUTES.workspace, element: <AdminDashboardPage /> },
  { path: APP_ROUTES.newElection, element: <AdminCreateElectionPage /> },
  { path: '/workspace/e/:electionId', element: <AdminElectionPage /> },

  // Auditor bridge routes
  { path: APP_ROUTES.auditorHome, element: <AuditorDashboardPage /> },
  { path: '/auditor/e/:electionId', element: <AuditorElectionPage /> },

  // Dev-only helpers
  ...(import.meta.env.DEV ? [
    { path: '/dev/voter', element: <DevVoterInjectPage /> },
    { path: '/dev/admin', element: <DevAdminInjectPage /> },
  ] : []),

  { path: '*', element: <NotFoundPage /> },
])

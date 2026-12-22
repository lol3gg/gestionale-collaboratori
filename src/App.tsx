import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { AppLayout } from './components/layout/AppLayout'
import { RequireAuth } from './components/RequireAuth'
import { RequireRole } from './components/RequireRole'
import { FullPageSpinner } from './components/ui/Spinner'
import { useProfile } from './hooks/useProfile'
import { isSupabaseConfigured } from './lib/supabase'
import { LoginPage } from './pages/LoginPage'
import { SetupPage } from './pages/SetupPage'

const DashboardPage = lazy(() =>
  import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage })),
)
const StatistichePage = lazy(() =>
  import('./pages/StatistichePage').then((m) => ({ default: m.StatistichePage })),
)
const CalendarioPage = lazy(() =>
  import('./pages/CalendarioPage').then((m) => ({ default: m.CalendarioPage })),
)
const AziendePage = lazy(() =>
  import('./pages/AziendePage').then((m) => ({ default: m.AziendePage })),
)
const RicercaPage = lazy(() =>
  import('./pages/RicercaPage').then((m) => ({ default: m.RicercaPage })),
)
const CollaboratoriPage = lazy(() =>
  import('./pages/CollaboratoriPage').then((m) => ({ default: m.CollaboratoriPage })),
)
const ImpostazioniPage = lazy(() =>
  import('./pages/ImpostazioniPage').then((m) => ({ default: m.ImpostazioniPage })),
)
const LeMieAziendePage = lazy(() =>
  import('./pages/LeMieAziendePage').then((m) => ({ default: m.LeMieAziendePage })),
)
const TutteLeAziendePage = lazy(() =>
  import('./pages/TutteLeAziendePage').then((m) => ({ default: m.TutteLeAziendePage })),
)

function DefaultRedirect() {
  const { profile, loading } = useProfile()
  if (loading) return <FullPageSpinner />
  if (!profile) return <Navigate to="/login" replace />
  if (profile.role === 'collaboratore') return <Navigate to="/le-mie-aziende" replace />
  return <Navigate to="/dashboard" replace />
}

export function App() {
  if (!isSupabaseConfigured) return <SetupPage />

  return (
    <Suspense fallback={<FullPageSpinner />}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route element={<RequireAuth />}>
          <Route element={<AppLayout />}>
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/statistiche" element={<StatistichePage />} />
            <Route path="/calendario" element={<CalendarioPage />} />
            <Route path="/tutte-le-aziende" element={<TutteLeAziendePage />} />
            <Route path="/le-mie-aziende" element={<LeMieAziendePage />} />
            <Route path="/chiamate" element={<Navigate to="/le-mie-aziende" replace />} />
            <Route element={<RequireRole role="admin" />}>
              <Route path="/aziende" element={<AziendePage />} />
              <Route path="/ricerca" element={<RicercaPage />} />
              <Route path="/collaboratori" element={<CollaboratoriPage />} />
              <Route path="/impostazioni" element={<ImpostazioniPage />} />
            </Route>
          </Route>
        </Route>
        <Route path="*" element={<DefaultRedirect />} />
      </Routes>
    </Suspense>
  )
}

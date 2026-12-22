import { Navigate, Outlet } from 'react-router-dom'
import { useProfile } from '../hooks/useProfile'
import { FullPageSpinner } from './ui/Spinner'

export function RequireAuth() {
  const { profile, loading } = useProfile()

  if (loading) return <FullPageSpinner />
  if (!profile) return <Navigate to="/login" replace />

  return <Outlet />
}

import { useQuery } from '@tanstack/react-query'
import { getDashboardStats, queryKeys } from '../lib/api'
import { useActiveSettoreId } from '../lib/sector'
import type { Profile } from '../types'

export function useDashboardStats(profile: Profile | null) {
  const settoreId = useActiveSettoreId() ?? ''
  return useQuery({
    queryKey: queryKeys.dashboard(settoreId, profile?.id ?? 'anon', profile?.role ?? 'collaboratore'),
    queryFn: () => {
      if (!profile) throw new Error('Profilo non disponibile')
      return getDashboardStats({ id: profile.id, role: profile.role })
    },
    enabled: profile !== null && Boolean(settoreId),
  })
}

import { useQuery } from '@tanstack/react-query'
import { getTeamCallStats, queryKeys } from '../lib/api'
import { keepSameSector, useActiveSettoreId } from '../lib/sector'
import type { Profile } from '../types'

export function useTeamStats(profile: Profile | null) {
  const settoreId = useActiveSettoreId() ?? ''
  return useQuery({
    queryKey: queryKeys.teamStats(settoreId, profile?.id ?? 'anon'),
    queryFn: () => getTeamCallStats(),
    enabled: profile !== null && Boolean(settoreId),
    placeholderData: keepSameSector(settoreId),
  })
}

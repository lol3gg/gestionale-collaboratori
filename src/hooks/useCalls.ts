import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useToast } from '../components/ui/Toast'
import {
  claimCompany,
  getCallLogs,
  getCallQueue,
  getCompanyGeoOptions,
  getPoolCompanies,
  queryKeys,
  recordCallOutcome,
  releaseCompany,
  undoCall,
  type CallQueueParams,
  type PoolParams,
  type PoolResult,
} from '../lib/api'
import { keepSameSector, useActiveSettoreId } from '../lib/sector'
import { errorMessage } from '../lib/validators'
import type { Actor, CallOutcomeInput, Profile } from '../types'

function toActor(profile: Profile): Actor {
  return { id: profile.id, full_name: profile.full_name, role: profile.role }
}

function useRefreshCalls() {
  const queryClient = useQueryClient()
  return async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['companies'] }),
      queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
      queryClient.invalidateQueries({ queryKey: ['call-queue'] }),
      queryClient.invalidateQueries({ queryKey: ['call-logs'] }),
      queryClient.invalidateQueries({ queryKey: queryKeys.collaborators }),
    ])
  }
}

export function useCompanyGeoOptions(profile: Profile | null, region?: string, province?: string) {
  const settoreId = useActiveSettoreId() ?? ''
  return useQuery({
    queryKey: queryKeys.companyGeo(settoreId, region ?? '', province ?? ''),
    queryFn: () => getCompanyGeoOptions(region, province),
    enabled: profile !== null && Boolean(settoreId),
    staleTime: 10 * 60_000,
    placeholderData: keepSameSector(settoreId),
  })
}

function isConflict(error: unknown): boolean {
  const message = errorMessage(error).toLowerCase()
  return message.includes('già assegnata') || message.includes('gia assegnata')
}

export function useCallQueue(profile: Profile | null, params?: CallQueueParams) {
  const settoreId = useActiveSettoreId() ?? ''
  return useQuery({
    queryKey: queryKeys.callQueue(settoreId, profile?.id ?? 'none', params),
    queryFn: () => {
      if (!profile) throw new Error('Sessione non disponibile')
      return getCallQueue(toActor(profile), params)
    },
    enabled: profile !== null && Boolean(params) && Boolean(settoreId),
    placeholderData: keepSameSector(settoreId),
  })
}

export function usePool(profile: Profile | null, params: PoolParams) {
  const settoreId = useActiveSettoreId() ?? ''
  return useQuery({
    queryKey: ['call-queue', settoreId, 'pool', profile?.id, params],
    queryFn: () => getPoolCompanies(params),
    enabled: profile !== null && Boolean(settoreId),
    placeholderData: keepSameSector(settoreId),
    refetchInterval: 45_000,
    refetchOnWindowFocus: true,
  })
}

export function useCompanyCalls(companyId: string | null, profile: Profile | null) {
  const settoreId = useActiveSettoreId() ?? ''
  return useQuery({
    queryKey: queryKeys.callLogs(settoreId, companyId ?? 'none'),
    queryFn: () => {
      if (!profile || !companyId) throw new Error('Sessione non disponibile')
      return getCallLogs(companyId, toActor(profile))
    },
    enabled: profile !== null && companyId !== null && Boolean(settoreId),
  })
}

export function useRecordCall(profile: Profile | null) {
  const refresh = useRefreshCalls()
  const toast = useToast()
  return useMutation({
    mutationFn: (input: CallOutcomeInput) => {
      if (!profile) throw new Error('Sessione non disponibile')
      return recordCallOutcome(input, toActor(profile))
    },
    onSuccess: async () => {
      await refresh()
    },
    onError: async (error) => {
      toast.error(errorMessage(error))
      if (isConflict(error)) await refresh()
    },
  })
}

export function useUndoCall(profile: Profile | null) {
  const refresh = useRefreshCalls()
  const toast = useToast()
  return useMutation({
    mutationFn: (logId: string) => {
      if (!profile) throw new Error('Sessione non disponibile')
      return undoCall(logId, toActor(profile))
    },
    onSuccess: async () => {
      await refresh()
      toast.success('Esito annullato')
    },
    onError: (error) => toast.error(errorMessage(error)),
  })
}

export function useClaimCompany(profile: Profile | null) {
  const queryClient = useQueryClient()
  const refresh = useRefreshCalls()
  const toast = useToast()
  return useMutation({
    mutationFn: (id: string) => {
      if (!profile) throw new Error('Sessione non disponibile')
      return claimCompany(id, toActor(profile))
    },
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey: ['call-queue', 'pool'] })
      const previous = queryClient.getQueriesData<PoolResult>({ queryKey: ['call-queue', 'pool'] })
      queryClient.setQueriesData<PoolResult>({ queryKey: ['call-queue', 'pool'] }, (old) => {
        if (!old) return old
        const next = old.companies.filter((row) => row.id !== id)
        if (next.length === old.companies.length) return old
        return { ...old, companies: next, total: Math.max(0, old.total - 1) }
      })
      return { previous }
    },
    onSuccess: async () => {
      await refresh()
      toast.success('Azienda presa in carico')
    },
    onError: async (error, _id, context) => {
      context?.previous.forEach(([key, data]) => queryClient.setQueryData(key, data))
      toast.error(errorMessage(error))
      if (isConflict(error)) await refresh()
    },
  })
}

export function useClaimCompanies(profile: Profile | null) {
  const queryClient = useQueryClient()
  const refresh = useRefreshCalls()
  const toast = useToast()
  return useMutation({
    mutationFn: async (ids: string[]) => {
      if (!profile) throw new Error('Sessione non disponibile')
      const actor = toActor(profile)
      const results = await Promise.allSettled(ids.map((id) => claimCompany(id, actor)))
      const ok = results.filter((r) => r.status === 'fulfilled').length
      const failed = results.flatMap((r, i) => {
        if (r.status !== 'rejected') return []
        return [{ id: ids[i]!, message: errorMessage(r.reason) }]
      })
      return { ok, failed }
    },
    onMutate: async (ids) => {
      await queryClient.cancelQueries({ queryKey: ['call-queue', 'pool'] })
      const previous = queryClient.getQueriesData<PoolResult>({ queryKey: ['call-queue', 'pool'] })
      const idSet = new Set(ids)
      queryClient.setQueriesData<PoolResult>({ queryKey: ['call-queue', 'pool'] }, (old) => {
        if (!old) return old
        const next = old.companies.filter((row) => !idSet.has(row.id))
        const removed = old.companies.length - next.length
        if (removed === 0) return old
        return { ...old, companies: next, total: Math.max(0, old.total - removed) }
      })
      return { previous }
    },
    onSuccess: async (result) => {
      await refresh()
      if (result.ok > 0) {
        toast.success(
          `${result.ok} aziende prese in carico: le trovi in “Le mie aziende”`,
        )
      }
      if (result.failed.length > 0) {
        const first = result.failed[0]?.message
        toast.error(
          result.failed.length === 1
            ? first || '1 azienda non è stata presa in carico'
            : `${result.failed.length} aziende non prese in carico${first ? `: ${first}` : ''}`,
        )
      }
    },
    onError: (error, _ids, context) => {
      context?.previous.forEach(([key, data]) => queryClient.setQueryData(key, data))
      toast.error(errorMessage(error))
    },
  })
}

export function useReleaseCompany(profile: Profile | null) {
  const refresh = useRefreshCalls()
  const toast = useToast()
  return useMutation({
    mutationFn: (id: string) => {
      if (!profile) throw new Error('Sessione non disponibile')
      return releaseCompany(id, toActor(profile))
    },
    onSuccess: async () => {
      await refresh()
      toast.success('Azienda rimessa nel pool')
    },
    onError: (error) => toast.error(errorMessage(error)),
  })
}

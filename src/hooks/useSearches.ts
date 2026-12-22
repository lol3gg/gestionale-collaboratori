import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useToast } from '../components/ui/Toast'
import {
  addSearchResultsToCompanies,
  cancelImportBatch,
  discardSearchResults,
  deletePlacesSearch,
  estimatePlacesSearch,
  getPlacesSearches,
  listSearchProvinces,
  getSearchCoverage,
  getSearchJob,
  getSearchResults,
  queryKeys,
  SEARCH_RESULTS_PAGE,
} from '../lib/api'
import { nextSearchResultsOffset } from '../lib/searchResults'
import {
  invokeSearchCompaniesCancel,
  invokeSearchCompaniesPause,
  invokeSearchCompaniesProcess,
  invokeSearchCompaniesResume,
  invokeSearchCompaniesStart,
} from '../lib/searchCompanies'
import { keepSameSector, useActiveSettoreId } from '../lib/sector'
import { errorMessage } from '../lib/validators'
import type { PlacesSearchDraft } from '../types'

export function usePlacesSearches(enabled = true) {
  const settoreId = useActiveSettoreId() ?? ''
  return useQuery({
    queryKey: queryKeys.searches(settoreId),
    placeholderData: keepSameSector(settoreId),
    queryFn: getPlacesSearches,
    enabled: enabled && Boolean(settoreId),
    refetchInterval: (query) => {
      const rows = query.state.data
      if (!rows) return false
      const active = rows.some((s) => s.status === 'queued' || s.status === 'running')
      return active ? 3000 : false
    },
  })
}

export function useSearchJob(searchId: string | null, enabled = true) {
  const settoreId = useActiveSettoreId() ?? ''
  return useQuery({
    queryKey: queryKeys.searchJob(settoreId, searchId ?? ''),
    queryFn: () => getSearchJob(searchId!),
    enabled: Boolean(searchId) && enabled && Boolean(settoreId),
    refetchInterval: (query) => {
      const job = query.state.data
      if (!job) return false
      if (job.status === 'queued' || job.status === 'running') return 2500
      return false
    },
  })
}

export function useSearchCoverage(searchId: string | null, enabled = true, poll = false) {
  const settoreId = useActiveSettoreId() ?? ''
  return useQuery({
    queryKey: queryKeys.searchCoverage(settoreId, searchId ?? ''),
    queryFn: () => getSearchCoverage(searchId!),
    enabled: Boolean(searchId) && enabled && Boolean(settoreId),
    refetchInterval: poll ? 4000 : false,
  })
}

export function useSearchResults(searchId: string | null, enabled = true, poll = false) {
  const settoreId = useActiveSettoreId() ?? ''
  return useInfiniteQuery({
    queryKey: queryKeys.searchResults(settoreId, searchId ?? ''),
    queryFn: ({ pageParam }) => getSearchResults(searchId!, pageParam, SEARCH_RESULTS_PAGE),
    initialPageParam: 0,
    getNextPageParam: (_lastPage, allPages) => nextSearchResultsOffset(allPages),
    enabled: Boolean(searchId) && enabled && Boolean(settoreId),
    placeholderData: keepSameSector(settoreId),
    refetchInterval: poll ? 4000 : false,
  })
}

export function useSearchProvinces(enabled = true) {
  const settoreId = useActiveSettoreId() ?? ''
  return useQuery({
    queryKey: [...queryKeys.searchProvinces, settoreId],
    queryFn: () => listSearchProvinces(settoreId),
    enabled: enabled && Boolean(settoreId),
    staleTime: 15_000,
  })
}

export function useEstimatePlacesSearch() {
  const toast = useToast()
  return useMutation({
    mutationFn: estimatePlacesSearch,
    onError: (error) => toast.error(errorMessage(error)),
  })
}

export function useStartPlacesSearch() {
  const queryClient = useQueryClient()
  const settoreId = useActiveSettoreId() ?? ''
  const toast = useToast()
  return useMutation({
    mutationFn: (draft: PlacesSearchDraft) => invokeSearchCompaniesStart(draft),
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.searches(settoreId) })
      await queryClient.invalidateQueries({ queryKey: queryKeys.searchProvinces })
      if (result.search_id) {
        await queryClient.invalidateQueries({ queryKey: queryKeys.searchJob(settoreId, result.search_id) })
        await queryClient.invalidateQueries({ queryKey: queryKeys.searchResults(settoreId, result.search_id) })
        await queryClient.invalidateQueries({ queryKey: queryKeys.searchCoverage(settoreId, result.search_id) })
      }
      if (result.error && result.done) {
        toast.error(result.error)
      } else if ((result as { reused?: boolean }).reused) {
        toast.success(result.error ?? 'Ricerca già attiva ripresa')
      } else if (result.done) {
        toast.success('Ricerca completata')
      } else {
        toast.success('Ricerca avviata in background')
      }
    },
    onError: (error) => toast.error(errorMessage(error)),
  })
}

export function useProcessPlacesSearch() {
  const queryClient = useQueryClient()
  const settoreId = useActiveSettoreId() ?? ''
  return useMutation({
    mutationFn: (searchId: string) => invokeSearchCompaniesProcess(searchId),
    onSuccess: async (_result, searchId) => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.searches(settoreId) })
      await queryClient.invalidateQueries({ queryKey: queryKeys.searchJob(settoreId, searchId) })
      await queryClient.invalidateQueries({ queryKey: queryKeys.searchResults(settoreId, searchId) })
      await queryClient.invalidateQueries({ queryKey: queryKeys.searchCoverage(settoreId, searchId) })
    },
  })
}

export function usePausePlacesSearch() {
  const queryClient = useQueryClient()
  const settoreId = useActiveSettoreId() ?? ''
  const toast = useToast()
  return useMutation({
    mutationFn: (searchId: string) => invokeSearchCompaniesPause(searchId),
    onSuccess: async (_result, searchId) => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.searches(settoreId) })
      await queryClient.invalidateQueries({ queryKey: queryKeys.searchJob(settoreId, searchId) })
      toast.success('Ricerca in pausa')
    },
    onError: (error) => toast.error(errorMessage(error)),
  })
}

export function useResumePlacesSearch() {
  const queryClient = useQueryClient()
  const settoreId = useActiveSettoreId() ?? ''
  const toast = useToast()
  return useMutation({
    mutationFn: (searchId: string) => invokeSearchCompaniesResume(searchId),
    onSuccess: async (result, searchId) => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.searches(settoreId) })
      await queryClient.invalidateQueries({ queryKey: queryKeys.searchJob(settoreId, searchId) })
      await queryClient.invalidateQueries({ queryKey: queryKeys.searchResults(settoreId, searchId) })
      await queryClient.invalidateQueries({ queryKey: queryKeys.searchCoverage(settoreId, searchId) })
      if (result.paused) toast.error(result.error ?? 'In pausa per limite')
      else toast.success('Ricerca ripresa')
    },
    onError: (error) => toast.error(errorMessage(error)),
  })
}

export function useCancelPlacesSearch() {
  const queryClient = useQueryClient()
  const settoreId = useActiveSettoreId() ?? ''
  const toast = useToast()
  return useMutation({
    mutationFn: (searchId: string) => invokeSearchCompaniesCancel(searchId),
    onSuccess: async (_result, searchId) => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.searches(settoreId) })
      await queryClient.invalidateQueries({ queryKey: queryKeys.searchJob(settoreId, searchId) })
      await queryClient.invalidateQueries({ queryKey: queryKeys.searchCoverage(settoreId, searchId) })
      toast.success('Ricerca annullata')
    },
    onError: (error) => toast.error(errorMessage(error)),
  })
}

export function useDeletePlacesSearch() {
  const queryClient = useQueryClient()
  const settoreId = useActiveSettoreId() ?? ''
  const toast = useToast()
  return useMutation({
    mutationFn: (id: string) => deletePlacesSearch(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.searches(settoreId) })
      await queryClient.invalidateQueries({ queryKey: queryKeys.searchProvinces })
      toast.success('Ricerca eliminata')
    },
    onError: (error) => toast.error(errorMessage(error)),
  })
}

export function useAddSearchResults() {
  const queryClient = useQueryClient()
  const settoreId = useActiveSettoreId() ?? ''
  const toast = useToast()
  return useMutation({
    mutationFn: (ids: string[]) => addSearchResultsToCompanies(ids),
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: ['search-results'] })
      await queryClient.invalidateQueries({ queryKey: queryKeys.searches(settoreId) })
      await queryClient.invalidateQueries({ queryKey: queryKeys.searchProvinces })
      await queryClient.invalidateQueries({ queryKey: ['companies'] })
      const parts = [`${result.inserted} aggiunte`]
      if (result.duplicates) parts.push(`${result.duplicates} doppioni scartati`)
      if (result.doubtful) parts.push(`${result.doubtful} dubbi`)
      if (result.skipped) parts.push(`${result.skipped} saltate`)
      toast.success(parts.join(' · '))
    },
    onError: (error) => toast.error(errorMessage(error)),
  })
}

export function useCancelImportBatch() {
  const queryClient = useQueryClient()
  const settoreId = useActiveSettoreId() ?? ''
  const toast = useToast()
  return useMutation({
    mutationFn: (batchId: string) => cancelImportBatch(batchId),
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.searches(settoreId) })
      await queryClient.invalidateQueries({ queryKey: queryKeys.searchProvinces })
      await queryClient.invalidateQueries({ queryKey: ['companies'] })
      const msg = `${result.deleted} eliminate`
      const kept =
        result.kept > 0
          ? ` · ${result.kept} mantenute (assegnate: ${result.kept_assigned}, con chiamate: ${result.kept_called})`
          : ''
      toast.success(msg + kept)
    },
    onError: (error) => toast.error(errorMessage(error)),
  })
}

export function useDiscardSearchResults() {
  const queryClient = useQueryClient()
  const toast = useToast()
  return useMutation({
    mutationFn: ({ ids, discarded }: { ids: string[]; discarded?: boolean }) =>
      discardSearchResults(ids, discarded ?? true),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['search-results'] })
      await queryClient.invalidateQueries({ queryKey: queryKeys.searchProvinces })
      toast.success('Risultati aggiornati')
    },
    onError: (error) => toast.error(errorMessage(error)),
  })
}

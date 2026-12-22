import { useEffect, useMemo, useState } from 'react'
import { useDebouncedValue } from './useDebouncedValue'
import { useSearchParams } from 'react-router-dom'
import { useToast } from '../components/ui/Toast'
import {
  CALL_TABS,
  clearAcceptedReturn,
  emptyCallTabCounts,
  isCallTab,
  peekAcceptedReturn,
  rememberAcceptedReturn,
  type CallTab,
} from '../lib/calls'
import { errorMessage } from '../lib/validators'
import type { Company, CompanyStatus, Profile } from '../types'
import { useAssignCompany } from './useCompanies'
import {
  useCallQueue,
  useClaimCompany,
  useCompanyGeoOptions,
  useRecordCall,
  useReleaseCompany,
  useUndoCall,
} from './useCalls'
import { usePeople } from './useCollaborators'

export const CALL_PAGE_SIZE = 25

export function useCallQueueBoard(
  profile: Profile | null,
  options?: { mineOnly?: boolean; tabs?: { id: CallTab; label: string }[] },
) {
  const mineOnly = Boolean(options?.mineOnly)
  const tabs = options?.tabs ?? CALL_TABS
  const peopleQuery = usePeople()
  const record = useRecordCall(profile)
  const undo = useUndoCall(profile)
  const claim = useClaimCompany(profile)
  const release = useReleaseCompany(profile)
  const assign = useAssignCompany(profile)
  const toast = useToast()
  const [searchParams] = useSearchParams()
  const [tab, setTabState] = useState<CallTab>('da_chiamare')

  useEffect(() => {
    const fromUrl = searchParams.get('tab')
    if (isCallTab(fromUrl)) {
      setTabState(fromUrl)
      return
    }
    if (peekAcceptedReturn()) setTabState('accettato')
  }, [searchParams])

  const setTab = (next: CallTab) => {
    if (next !== 'accettato') clearAcceptedReturn()
    setTabState(next)
  }
  const [query, setQuery] = useState('')
  const debouncedQuery = useDebouncedValue(query, 300)
  const [region, setRegion] = useState('')
  const [province, setProvince] = useState('')
  const [city, setCity] = useState('')
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [callbackFor, setCallbackFor] = useState<Company | null>(null)
  const [pageCount, setPageCount] = useState(1)

  const params = useMemo(
    () => ({
      tab,
      query: debouncedQuery.trim() || undefined,
      region: region || undefined,
      province: province || undefined,
      city: city || undefined,
      offset: 0,
      limit: pageCount * CALL_PAGE_SIZE,
      mineOnly: mineOnly || undefined,
      tabs: tabs.map((item) => item.id),
    }),
    [tab, debouncedQuery, region, province, city, pageCount, mineOnly, tabs],
  )

  const geoQuery = useCompanyGeoOptions(profile, region || undefined, province || undefined)

  const queue = useCallQueue(profile, params)

  useEffect(() => {
    setPageCount(1)
  }, [tab, debouncedQuery, region, province, city])

  const people = peopleQuery.data ?? []
  const companies = queue.data?.companies ?? []
  const logs = queue.data?.logs ?? []
  const counts = queue.data?.counts ?? emptyCallTabCounts()
  const total = queue.data?.total ?? 0
  const hasMore = companies.length < total

  const regions = geoQuery.data?.regions ?? []
  const provinces = geoQuery.data?.provinces ?? []
  const cities = geoQuery.data?.cities ?? []

  const busyId =
    (record.isPending ? record.variables?.companyId : null) ??
    (claim.isPending ? claim.variables : null) ??
    (release.isPending ? release.variables : null) ??
    (assign.isPending ? assign.variables?.id : null) ??
    null

  const saveOutcome = async (company: Company, outcome: CompanyStatus, callbackAt: string | null) => {
    if (!profile) throw new Error('Sessione non disponibile')
    const wasPool = company.assignee_id === null && profile.role === 'collaboratore'
    try {
      const result = await record.mutateAsync({
        companyId: company.id,
        outcome,
        note: notes[company.id]?.trim() ? notes[company.id].trim() : null,
        callbackAt,
      })
      setNotes((current) => ({ ...current, [company.id]: '' }))
      setCallbackFor(null)
      if (outcome === 'accettato') {
        rememberAcceptedReturn()
        toast.success('Azienda accettata. Resta in Accettato anche se non fissi la call.')
      } else if (outcome === 'non_risponde') {
        setTab('da_richiamare')
        toast.success('Non risponde. La trovi in Da richiamare.', {
          label: 'Annulla',
          onClick: () => undo.mutate(result.log.id),
        })
      } else {
        toast.success(wasPool ? 'Esito registrato e azienda presa in carico' : 'Esito registrato', {
          label: 'Annulla',
          onClick: () => undo.mutate(result.log.id),
        })
      }
      return result
    } catch (error) {
      throw error instanceof Error ? error : new Error(errorMessage(error))
    }
  }

  const loadMore = () => setPageCount((current) => current + 1)

  return {
    queue,
    people,
    logs,
    tab,
    setTab,
    query,
    setQuery,
    region,
    setRegion,
    province,
    setProvince,
    city,
    setCity,
    notes,
    setNotes,
    callbackFor,
    setCallbackFor,
    counts,
    visible: companies,
    visibleTotal: total,
    hasMore,
    loadMore,
    regions,
    provinces,
    cities,
    busyId,
    record,
    undo,
    claim,
    release,
    assign,
    saveOutcome,
    tabs,
  }
}

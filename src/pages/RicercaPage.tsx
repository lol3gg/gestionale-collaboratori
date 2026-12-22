import { useEffect, useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Pause, Play, RefreshCw, Search as SearchIcon, Trash2, Undo2 } from 'lucide-react'
import { PageHeader } from '../components/layout/PageHeader'
import { Badge, type BadgeVariant } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { EmptyState } from '../components/ui/EmptyState'
import { controlClassName } from '../components/ui/Input'
import { Modal } from '../components/ui/Modal'
import { Spinner } from '../components/ui/Spinner'
import { useToast } from '../components/ui/Toast'
import { useProfile } from '../hooks/useProfile'
import {
  useAddSearchResults,
  useCancelImportBatch,
  useDiscardSearchResults,
  useDeletePlacesSearch,
  useEstimatePlacesSearch,
  usePausePlacesSearch,
  usePlacesSearches,
  useResumePlacesSearch,
  useCancelPlacesSearch,
  useSearchCoverage,
  useSearchJob,
  useSearchProvinces,
  useSearchResults,
  useStartPlacesSearch,
} from '../hooks/useSearches'
import { getPlacesSearchKeywords, getRegionSearchReport, queryKeys } from '../lib/api'
import { useActiveSettoreId, useSector } from '../lib/sector'
import { mergeSearchResultPages } from '../lib/searchResults'
import { provinceName } from '../lib/provinces'
import { formatDateTime } from '../lib/format'
import { errorMessage } from '../lib/validators'
import {
  KEYWORD_PRESETS,
  type BatchSummary,
  type PlacesEstimate,
  type PlacesSearch,
  type RegionSearchReport,
  type SearchProvinceOption,
  type SearchResultRow,
  type SearchStatus,
} from '../types'

/** Tetto alto di default: la regione intera (comuni × keyword) viene calcolata da sola. */
const DEFAULT_MAX = 5000

const statusMeta: Record<SearchStatus, { label: string; variant: BadgeVariant }> = {
  draft: { label: 'Bozza', variant: 'quiet' },
  queued: { label: 'In coda', variant: 'info' },
  running: { label: 'In corso', variant: 'warning' },
  completed: { label: 'Completata', variant: 'success' },
  partial_error: { label: 'Errore parziale', variant: 'violet' },
  failed: { label: 'Errore', variant: 'danger' },
  cancelled: { label: 'Annullata', variant: 'quiet' },
  paused: { label: 'In pausa', variant: 'info' },
  paused_limit: { label: 'Pausa per limite', variant: 'warning' },
}

function formatEur(value: number): string {
  return new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' }).format(value)
}

function provinceCountLabel(item: SearchProvinceOption): string {
  if (item.covered) return 'Già cercata'
  if (item.comuni_fatti > 0 && item.comuni_fatti < item.comuni) {
    return `${item.comuni_fatti} comuni su ${item.comuni}`
  }
  return `${item.comuni} comuni`
}

function summarizeSearch(search: PlacesSearch): string {
  const code = search.provinces[0]
  const area = code
    ? `${code} · ${provinceName(code)}`
    : search.regions.length > 0
      ? search.regions.join(', ')
      : search.region ?? ''
  return [area, search.keywords.slice(0, 2).join(', ')].filter(Boolean).join(' · ')
}

export function RicercaPage() {
  const queryClient = useQueryClient()
  const toast = useToast()
  const { profile, loading } = useProfile()
  const isAdmin = profile?.role === 'admin'
  const historyQuery = usePlacesSearches(isAdmin)
  const provincesQuery = useSearchProvinces(isAdmin)
  const startSearch = useStartPlacesSearch()
  const pauseSearch = usePausePlacesSearch()
  const resumeSearch = useResumePlacesSearch()
  const cancelSearch = useCancelPlacesSearch()
  const deleteSearch = useDeletePlacesSearch()
  const addResults = useAddSearchResults()
  const discardResults = useDiscardSearchResults()
  const cancelBatch = useCancelImportBatch()
  const estimateMutation = useEstimatePlacesSearch()

  const [provinceCode, setProvinceCode] = useState('')
  const [provinceFilter, setProvinceFilter] = useState('')
  const [keywordOptions, setKeywordOptions] = useState<string[]>([...KEYWORD_PRESETS])
  const [presetKeywords, setPresetKeywords] = useState<string[]>([...KEYWORD_PRESETS])
  const [customKeyword, setCustomKeyword] = useState('')
  const [maxRequests, setMaxRequests] = useState(DEFAULT_MAX)
  const [autoAdd, setAutoAdd] = useState(true)
  const [estimate, setEstimate] = useState<PlacesEstimate | null>(null)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [cancelOpen, setCancelOpen] = useState(false)
  const [deleteSearchId, setDeleteSearchId] = useState<string | null>(null)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [onlyPhone, setOnlyPhone] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [hideDiscarded, setHideDiscarded] = useState(true)

  const jobQuery = useSearchJob(activeId, Boolean(activeId))
  const jobStatus = jobQuery.data?.status
  const isActiveRun = jobStatus === 'queued' || jobStatus === 'running'
  const resultsQuery = useSearchResults(activeId, Boolean(activeId), isActiveRun)
  const coverageQuery = useSearchCoverage(activeId, Boolean(activeId), isActiveRun)

  const keywords = useMemo(() => {
    const allowed = new Set(keywordOptions.map((item) => item.trim().toLowerCase()).filter(Boolean))
    const custom = customKeyword.trim()
    const set = new Set(
      presetKeywords.map((item) => item.trim()).filter((item) => allowed.has(item.toLowerCase())),
    )
    if (custom && allowed.has(custom.toLowerCase())) set.add(custom)
    return [...set]
  }, [presetKeywords, customKeyword, keywordOptions])

  const settoreId = useActiveSettoreId()
  const { active: activeSettore } = useSector()

  useEffect(() => {
    if (profile?.role !== 'admin' || !settoreId) return
    let cancelled = false
    void getPlacesSearchKeywords()
      .then((list) => {
        if (cancelled) return
        setKeywordOptions(list)
        setPresetKeywords(list)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [profile?.role, settoreId])

  const history = historyQuery.data ?? []
  const job = jobQuery.data
  const activeSearch = history.find((s) => s.id === activeId) ?? null
  const coverage = coverageQuery.data

  const mergedResults = useMemo(
    () => mergeSearchResultPages(resultsQuery.data?.pages ?? []),
    [resultsQuery.data],
  )
  const resultRows = mergedResults.rows
  const resultsTotal = mergedResults.total

  function loadMoreResults() {
    if (!resultsQuery.hasNextPage || resultsQuery.isFetchingNextPage) return
    void resultsQuery.fetchNextPage().catch((error: unknown) => {
      toast.error(errorMessage(error))
    })
  }

  const filteredResults = useMemo(() => {
    const results = resultRows
    return results.filter((row) => {
      if (hideDiscarded && row.discarded) return false
      if (onlyPhone && !row.phone.trim()) return false
      return true
    })
  }, [resultRows, hideDiscarded, onlyPhone])

  const selectableIds = useMemo(
    () =>
      filteredResults
        .filter((r) => !r.discarded && !r.added_company_id && !r.is_duplicate_in_db)
        .map((r) => r.id),
    [filteredResults],
  )

  useEffect(() => {
    setSelected(new Set())
  }, [activeId, onlyPhone, hideDiscarded])

  const provinces = useMemo(() => provincesQuery.data ?? [], [provincesQuery.data])
  const selectedProvince = provinces.find((item) => item.code === provinceCode) ?? null
  const coveredCodes = useMemo(
    () => new Set(provinces.filter((item) => item.covered).map((item) => item.code)),
    [provinces],
  )
  const visibleProvinces = useMemo(() => {
    const q = provinceFilter.trim().toLowerCase()
    if (!q) return provinces
    return provinces.filter((item) => {
      const region = item.region.toLowerCase()
      return (
        item.code.toLowerCase().includes(q) ||
        item.name.toLowerCase().includes(q) ||
        region.includes(q)
      )
    })
  }, [provinces, provinceFilter])
  const provinceGroups = useMemo(() => {
    const groups: Array<{ region: string; items: SearchProvinceOption[] }> = []
    for (const item of visibleProvinces) {
      const last = groups[groups.length - 1]
      if (last && last.region === item.region) last.items.push(item)
      else groups.push({ region: item.region, items: [item] })
    }
    return groups
  }, [visibleProvinces])

  const selectProvince = (item: SearchProvinceOption) => {
    if (item.covered) return
    setProvinceCode(item.code)
    setEstimate(null)
  }

  const togglePreset = (kw: string) => {
    setPresetKeywords((current) =>
      current.includes(kw) ? current.filter((k) => k !== kw) : [...current, kw],
    )
    setEstimate(null)
  }

  const runEstimate = async () => {
    if (!selectedProvince || selectedProvince.covered || keywords.length === 0) {
      setEstimate(null)
      return
    }
    const result = await estimateMutation.mutateAsync({
      regions: [selectedProvince.region],
      provinces: [selectedProvince.code],
      keywords,
    })
    setEstimate(result)
    if (result.queries > 0) {
      setMaxRequests(Math.max(DEFAULT_MAX, result.queries))
    }
    return result
  }

  useEffect(() => {
    if (!selectedProvince || selectedProvince.covered || keywords.length === 0) {
      setEstimate(null)
      return
    }
    const region = selectedProvince.region
    const code = selectedProvince.code
    const timer = window.setTimeout(() => {
      void estimateMutation
        .mutateAsync({
          regions: [region],
          provinces: [code],
          keywords,
        })
        .then((result) => {
          setEstimate(result)
          if (result.queries > 0) {
            setMaxRequests(Math.max(DEFAULT_MAX, result.queries))
          }
        })
        .catch(() => undefined)
    }, 350)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- stima solo su provincia e parole
  }, [selectedProvince?.code, selectedProvince?.covered, selectedProvince?.region, keywords])

  useEffect(() => {
    if (activeSearch?.status === 'completed') {
      void queryClient.invalidateQueries({ queryKey: queryKeys.searchProvinces })
    }
  }, [activeSearch?.status, activeSearch?.id, queryClient])

  const openConfirm = async () => {
    if (!selectedProvince || selectedProvince.covered) return
    const result = await runEstimate()
    if (result) setEstimate(result)
    setConfirmOpen(true)
  }

  const launchSearch = async () => {
    if (!selectedProvince || selectedProvince.covered) return
    const est = estimate ?? (await runEstimate())
    if (!est || est.comuni < 1) return
    const ceiling = Math.max(maxRequests, est.queries, 1)
    const result = await startSearch.mutateAsync({
      country: 'IT',
      regions: [selectedProvince.region],
      provinces: [selectedProvince.code],
      keywords,
      max_requests: ceiling,
      estimated_queries: est.queries,
      estimated_cost_eur: est.estimated_cost_eur,
      auto_add: autoAdd,
    })
    setConfirmOpen(false)
    if (result.search_id) setActiveId(result.search_id)
  }

  const relaunch = (search: PlacesSearch) => {
    const code = search.provinces[0] ?? ''
    if (code && coveredCodes.has(code)) return
    setProvinceCode(code)
    setProvinceFilter('')
    const known = new Set(keywordOptions)
    setPresetKeywords(search.keywords.filter((k) => known.has(k)))
    const unknown = search.keywords.filter((k) => !known.has(k))
    setCustomKeyword(unknown[0] ?? '')
    if (unknown.length > 1) {
      setKeywordOptions((prev) => [...new Set([...prev, ...unknown])])
      setPresetKeywords(search.keywords)
    }
    setMaxRequests(search.max_requests || DEFAULT_MAX)
    setAutoAdd(search.auto_add_to_companies)
    setEstimate(null)
    setActiveId(null)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const toggleRow = (id: string) => {
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const togglePage = () => {
    setSelected((current) => {
      const allSelected = selectableIds.every((id) => current.has(id))
      if (allSelected) return new Set()
      return new Set(selectableIds)
    })
  }

  if (loading || !profile) {
    return (
      <section>
        <PageHeader title="Ricerca" />
        <div className="flex justify-center py-24">
          <Spinner className="h-8 w-8 text-primary-600" />
        </div>
      </section>
    )
  }

  const progressPct =
    coverage && coverage.comuni_total > 0
      ? Math.min(100, Math.round((coverage.comuni_done / coverage.comuni_total) * 100))
      : job && job.comuni_total > 0
        ? Math.min(100, Math.round((job.comuni_done / job.comuni_total) * 100))
        : 0
  const running = activeSearch?.status === 'running' || activeSearch?.status === 'queued'
  const paused = activeSearch?.status === 'paused' || activeSearch?.status === 'paused_limit'
  const costPerReq = estimate?.cost_per_request_eur ?? 0.032
  const usedCost = (activeSearch?.actual_requests ?? 0) * costPerReq
  const summary = activeSearch?.summary

  return (
    <section className="mx-auto w-full max-w-6xl overflow-x-hidden pb-4">
      <PageHeader
        title="Ricerca"
        description="Si cerca una provincia per volta. Quando la ricerca è finita e le aziende nuove sono nel pool, quella provincia si chiude."
      />

      <div className="mb-5 rounded-2xl border border-primary-200 bg-primary-50 px-4 py-3 text-[15px] text-primary-900">
        Un’azienda già trovata (stesso posto Google, stesso telefono o stesso nome e indirizzo) non viene
        duplicata. La provincia resta selezionabile finché la ricerca non è conclusa e le aziende nuove non
        sono nel pool.
      </div>

      {/* 1 — Composer */}
      <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
        <div className="flex items-center gap-2.5 border-b border-line bg-surface-2/80 px-4 py-3.5 md:px-6">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-primary-50 text-primary-600">
            <SearchIcon className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold tracking-tight text-ink">Nuova ricerca</h2>
            <p className="text-xs text-muted">Italia · {activeSettore?.nome ?? 'settore'}</p>
          </div>
        </div>

        <div className="grid gap-0 lg:grid-cols-[minmax(0,1fr)_17.5rem]">
          <div className="space-y-5 p-4 md:p-6">
            <div>
              <div className="mb-1.5 flex items-baseline justify-between gap-3">
                <span className="text-sm font-medium text-ink">Provincia</span>
                <span className="text-xs tabular-nums text-muted">
                  {coveredCodes.size > 0 ? `${coveredCodes.size} chiuse · ` : ''}
                  {provinces.length} cercabili
                </span>
              </div>
              <input
                className={controlClassName}
                placeholder="Cerca provincia, sigla o regione…"
                value={provinceFilter}
                onChange={(e) => setProvinceFilter(e.target.value)}
              />
              <div className="mt-2 max-h-72 overflow-y-auto rounded-xl border border-line bg-canvas">
                {provincesQuery.isPending ? (
                  <div className="flex justify-center py-8">
                    <Spinner className="h-5 w-5 text-primary-600" />
                  </div>
                ) : provincesQuery.isError ? (
                  <p className="px-3 py-4 text-sm text-danger-fg">{errorMessage(provincesQuery.error)}</p>
                ) : provinceGroups.length === 0 ? (
                  <p className="px-3 py-4 text-sm text-muted">Nessuna provincia con questo filtro.</p>
                ) : (
                  provinceGroups.map((group) => (
                    <div key={group.region}>
                      <p className="sticky top-0 z-10 border-b border-line bg-surface-2 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">
                        {group.region}
                      </p>
                      <ul>
                        {group.items.map((item) => {
                          const on = item.code === provinceCode
                          return (
                            <li key={item.code}>
                              <button
                                type="button"
                                disabled={item.covered}
                                onClick={() => selectProvince(item)}
                                className={`flex w-full items-center gap-3 px-3 py-2 text-left text-sm transition ${
                                  item.covered
                                    ? 'cursor-not-allowed bg-canvas text-muted/70'
                                    : on
                                      ? 'bg-primary-50 text-primary-900'
                                      : 'hover:bg-surface'
                                }`}
                              >
                                <span className={`w-8 shrink-0 font-semibold tabular-nums ${item.covered ? '' : 'text-ink'}`}>
                                  {item.code}
                                </span>
                                <span className="min-w-0 flex-1 truncate">{item.name}</span>
                                <span className="shrink-0 text-xs tabular-nums text-muted">
                                  {provinceCountLabel(item)}
                                </span>
                              </button>
                            </li>
                          )
                        })}
                      </ul>
                    </div>
                  ))
                )}
              </div>
              {selectedProvince ? (
                <p className="mt-2 text-xs text-muted">
                  {selectedProvince.covered
                    ? `${selectedProvince.name} è chiusa: la ricerca è finita e le aziende sono nel pool.`
                    : selectedProvince.comuni_fatti > 0 &&
                        selectedProvince.comuni_fatti < selectedProvince.comuni
                      ? `${selectedProvince.code} · ${selectedProvince.name} · ${selectedProvince.comuni_fatti} comuni su ${selectedProvince.comuni}. La prossima ricerca copre solo i ${selectedProvince.comuni - selectedProvince.comuni_fatti} rimasti.`
                      : `${selectedProvince.code} · ${selectedProvince.name} · ${selectedProvince.comuni} comuni`}
                </p>
              ) : (
                <p className="mt-2 text-xs text-muted">Scegli una provincia. I paesi della provincia vengono cercati tutti.</p>
              )}
            </div>

            <fieldset>
              <legend className="mb-2 text-sm font-medium text-ink">Parole chiave</legend>
              {keywordOptions.length === 0 ? (
                <p className="text-sm text-muted">
                  Questo settore non ha ancora parole chiave. Aggiungile in Impostazioni prima di cercare.
                </p>
              ) : null}
              <div className="flex flex-wrap gap-2">
                {keywordOptions.map((kw) => {
                  const on = presetKeywords.includes(kw)
                  return (
                    <button
                      key={kw}
                      type="button"
                      onClick={() => togglePreset(kw)}
                      className={`rounded-lg border px-2.5 py-1.5 text-sm font-medium transition ${
                        on
                          ? 'border-primary-400 bg-primary-50 text-primary-800'
                          : 'border-line bg-canvas text-muted hover:border-primary-200 hover:text-ink'
                      }`}
                    >
                      {kw}
                    </button>
                  )
                })}
              </div>
              <input
                className={`${controlClassName} mt-3`}
                placeholder="Altra parola chiave…"
                value={customKeyword}
                onChange={(e) => {
                  setCustomKeyword(e.target.value)
                  setEstimate(null)
                }}
              />
              <p className="mt-1.5 text-xs text-muted">
                Modifica l’elenco in{' '}
                <Link to="/impostazioni" className="font-medium text-primary-700 underline-offset-2 hover:underline">
                  Impostazioni
                </Link>
                .
              </p>
            </fieldset>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1.5 block text-sm font-medium text-ink">Tetto richieste</span>
                <input
                  type="number"
                  min={1}
                  max={20000}
                  className={controlClassName}
                  value={maxRequests}
                  onChange={(e) => {
                    setMaxRequests(Math.max(1, Number(e.target.value) || 1))
                    setEstimate(null)
                  }}
                />
              </label>
              <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-line bg-canvas px-3 py-2.5 sm:mt-7">
                <input
                  type="checkbox"
                  checked={autoAdd}
                  onChange={(e) => setAutoAdd(e.target.checked)}
                />
                <span className="text-sm font-medium text-ink">Auto-inserisci in pool</span>
              </label>
            </div>
          </div>

          <aside className="flex flex-col border-t border-line bg-canvas/70 p-4 md:p-5 lg:border-t-0 lg:border-l">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">Stima</p>
            {estimateMutation.isPending && !estimate ? (
              <div className="flex flex-1 items-center justify-center py-10">
                <Spinner className="h-6 w-6 text-primary-600" />
              </div>
            ) : estimate ? (
              <div className="mt-3 flex flex-1 flex-col">
                <dl className="space-y-2.5 text-sm">
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="text-muted">Comuni</dt>
                    <dd className="font-semibold tabular-nums text-ink">{estimate.comuni}</dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="text-muted">Parole</dt>
                    <dd className="font-semibold tabular-nums text-ink">{estimate.keywords}</dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3 border-t border-line pt-2.5">
                    <dt className="text-muted">Richieste</dt>
                    <dd className="text-base font-bold tabular-nums text-ink">{estimate.queries}</dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="text-muted">Costo</dt>
                    <dd className="font-semibold tabular-nums text-ink">
                      {formatEur(estimate.estimated_cost_eur)}
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="text-muted">Tetto</dt>
                    <dd className="tabular-nums text-ink">{maxRequests}</dd>
                  </div>
                </dl>
                {estimate.comuni < 1 ? (
                  <p className="mt-3 text-xs font-medium text-danger-fg">
                    Nessun comune in database per {selectedProvince?.name ?? 'questa provincia'}.
                  </p>
                ) : null}
                {estimate.comuni_preview.length > 0 ? (
                  <details className="mt-3">
                    <summary className="cursor-pointer text-xs font-medium text-muted hover:text-ink">
                      Anteprima comuni ({estimate.comuni})
                    </summary>
                    <ul className="mt-2 max-h-28 space-y-0.5 overflow-y-auto text-xs text-muted">
                      {estimate.comuni_preview.map((c) => (
                        <li key={`${c.province}-${c.name}`}>
                          {c.name} ({c.province})
                        </li>
                      ))}
                      {estimate.comuni > estimate.comuni_preview.length ? (
                        <li>… +{estimate.comuni - estimate.comuni_preview.length}</li>
                      ) : null}
                    </ul>
                  </details>
                ) : null}
              </div>
            ) : (
              <p className="mt-3 flex-1 text-sm leading-relaxed text-muted">
                Scegli una provincia e almeno una parola chiave per vedere comuni, richieste e costo.
              </p>
            )}

            <div className="mt-5 grid gap-2">
              <Button
                className="w-full"
                disabled={
                  !selectedProvince ||
                  selectedProvince.covered ||
                  keywords.length === 0 ||
                  !estimate ||
                  estimate.comuni < 1
                }
                loading={startSearch.isPending}
                onClick={() => void openConfirm().catch(() => undefined)}
              >
                <Play className="h-4 w-4" aria-hidden="true" />
                Avvia ricerca
              </Button>
              <Button
                variant="secondary"
                className="w-full"
                loading={estimateMutation.isPending}
                disabled={!selectedProvince || selectedProvince.covered || keywords.length === 0}
                onClick={() => void runEstimate()}
              >
                Aggiorna stima
              </Button>
            </div>
          </aside>
        </div>
      </div>

      {/* 2 — History strip */}
      <div className="mt-7">
        <div className="mb-3 flex items-end justify-between gap-3">
          <div>
            <h2 className="text-[15px] font-semibold tracking-tight text-ink">Ricerche recenti</h2>
            <p className="mt-0.5 text-xs text-muted">Clicca per aprire progresso e risultati</p>
          </div>
          <span className="text-xs tabular-nums text-muted">{history.length}</span>
        </div>

        {historyQuery.isError ? (
          <p className="rounded-2xl border border-danger-dot/20 bg-danger-bg px-4 py-3 text-sm text-danger-fg">
            {errorMessage(historyQuery.error)}
          </p>
        ) : historyQuery.isPending ? (
          <div className="flex justify-center py-10">
            <Spinner className="h-6 w-6 text-primary-600" />
          </div>
        ) : history.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-line bg-surface px-4 py-8 text-center text-sm text-muted">
            Nessuna ricerca ancora. Avvia la prima dal pannello sopra.
          </div>
        ) : (
          <ul className="-mx-1 flex snap-x snap-mandatory gap-3 overflow-x-auto px-1 pb-2 [scrollbar-width:thin] [-webkit-overflow-scrolling:touch]">
            {history.map((search) => {
              const meta = statusMeta[search.status]
              const active = activeId === search.id
              return (
                <li key={search.id} className="w-[min(16.5rem,85vw)] shrink-0 snap-start">
                  <div
                    className={`flex h-full flex-col rounded-2xl border p-3.5 transition ${
                      active
                        ? 'border-primary-300 bg-primary-50 shadow-sm'
                        : 'border-line bg-surface hover:border-primary-200'
                    }`}
                  >
                    <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setActiveId(search.id)}>
                      <div className="flex items-start justify-between gap-2">
                        <p className="truncate text-sm font-semibold text-ink">{search.name}</p>
                        <Badge variant={meta.variant}>{meta.label}</Badge>
                      </div>
                      <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted">
                        {summarizeSearch(search)}
                      </p>
                      <p className="mt-2 text-[11px] text-muted">
                        {formatDateTime(search.created_at)}
                        {search.results_count > 0 ? ` · ${search.results_count} trovate` : ''}
                      </p>
                    </button>
                    <div className="mt-3 flex gap-1 border-t border-line/80 pt-2">
                      <Button
                        variant="ghost"
                        className="h-8 flex-1 px-2 text-xs"
                        disabled={search.provinces.some((code) => coveredCodes.has(code))}
                        title={
                          search.provinces.some((code) => coveredCodes.has(code))
                            ? 'Provincia già chiusa'
                            : 'Riporta provincia e parole nel modulo'
                        }
                        onClick={() => relaunch(search)}
                      >
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                        {search.provinces.some((code) => coveredCodes.has(code)) ? 'Chiusa' : 'Rilancia'}
                      </Button>
                      <Button
                        variant="ghost"
                        className="h-8 px-2 text-xs text-danger-fg"
                        loading={deleteSearch.isPending && deleteSearchId === search.id}
                        onClick={() => setDeleteSearchId(search.id)}
                        title="Elimina solo lo storico ricerca (le aziende restano)"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </Button>
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </div>

      {/* 3 — Active run + results */}
      <div className="mt-7 space-y-4">
        {!activeId ? (
          <EmptyState
            title="Nessuna ricerca aperta"
            description="Compila e avvia sopra, oppure seleziona una ricerca recente per vedere copertura e aziende trovate."
          />
        ) : (
          <>
            {activeSearch ? (
              <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
                <div className="flex flex-col gap-4 border-b border-line px-4 py-4 md:flex-row md:items-start md:justify-between md:px-6">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-semibold tracking-tight text-ink">
                        {activeSearch.name}
                      </h2>
                      <Badge variant={statusMeta[activeSearch.status].variant}>
                        {statusMeta[activeSearch.status].label}
                      </Badge>
                      {activeSearch.auto_add_to_companies ? (
                        <Badge variant="info">Auto-add</Badge>
                      ) : (
                        <Badge variant="quiet">Revisione</Badge>
                      )}
                    </div>
                    <p className="mt-1 text-sm text-muted">{summarizeSearch(activeSearch)}</p>
                  </div>
                  <div className="flex flex-wrap gap-2 md:justify-end">
                    {running ? (
                      <Button
                        variant="secondary"
                        loading={pauseSearch.isPending}
                        onClick={() => void pauseSearch.mutateAsync(activeSearch.id).catch(() => undefined)}
                      >
                        <Pause className="h-4 w-4" aria-hidden="true" />
                        Pausa
                      </Button>
                    ) : null}
                    {paused ? (
                      <Button
                        loading={resumeSearch.isPending}
                        onClick={() => void resumeSearch.mutateAsync(activeSearch.id).catch(() => undefined)}
                      >
                        <Play className="h-4 w-4" aria-hidden="true" />
                        Riprendi
                      </Button>
                    ) : null}
                    {running || paused ? (
                      <Button
                        variant="danger"
                        loading={cancelSearch.isPending}
                        onClick={() => void cancelSearch.mutateAsync(activeSearch.id).catch(() => undefined)}
                      >
                        Annulla
                      </Button>
                    ) : null}
                    {activeSearch.import_batch_id ? (
                      <Button variant="danger" onClick={() => setCancelOpen(true)}>
                        <Undo2 className="h-4 w-4" aria-hidden="true" />
                        Annulla lotto
                      </Button>
                    ) : null}
                  </div>
                </div>

                <div className="space-y-4 px-4 py-4 md:px-6">
                  <CoverageCards
                    coverage={coverage}
                    job={job}
                    activeSearch={activeSearch}
                    usedCost={usedCost}
                  />

                  {running || job?.status === 'running' ? (
                    <div>
                      <div className="mb-1.5 flex justify-between text-xs text-muted">
                        <span>
                          Copertura {coverage?.comuni_done ?? job?.comuni_done ?? 0}/
                          {coverage?.comuni_total ?? job?.comuni_total ?? '…'}
                        </span>
                        <span className="tabular-nums">{progressPct}%</span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-canvas">
                        <div
                          className="h-full rounded-full bg-primary-500 transition-all duration-500"
                          style={{ width: `${progressPct}%` }}
                        />
                      </div>
                    </div>
                  ) : null}

                  {activeSearch.error_message || job?.pause_summary || job?.last_error ? (
                    <p className="rounded-xl border border-warning-dot/25 bg-warning-bg px-3 py-2 text-sm text-warning-fg">
                      {job?.pause_summary ?? activeSearch.error_message ?? job?.last_error}
                    </p>
                  ) : null}

                  {(coverage?.cells_error ?? 0) > 0 ? (
                    <p className="text-sm text-danger-fg">
                      {coverage!.cells_error} celle in errore (dettaglio nel report).
                    </p>
                  ) : null}

                  {summary ? <FinalSummary summary={summary} /> : null}
                  {activeSearch.status === 'completed' ||
                  activeSearch.status === 'paused_limit' ||
                  activeSearch.status === 'cancelled' ? (
                    <RegionReportBlock searchId={activeSearch.id} />
                  ) : null}

                  {coverage && coverage.uncovered_comuni.length > 0 ? (
                    <div>
                      <h3 className="text-sm font-semibold text-ink">
                        Comuni non ancora coperti ({coverage.uncovered_comuni.length})
                      </h3>
                      <ul className="mt-2 max-h-36 space-y-1 overflow-y-auto rounded-xl border border-line bg-canvas px-3 py-2 text-sm text-muted">
                        {coverage.uncovered_comuni.map((c) => (
                          <li key={c.comune_id} className="flex justify-between gap-2">
                            <span>
                              {c.name} ({c.province})
                            </span>
                            <span className="tabular-nums text-xs">{c.pending_cells} celle</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </div>
              </div>
            ) : null}

            {running || paused || filteredResults.length > 0 || !activeSearch?.auto_add_to_companies ? (
              <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
                <div className="flex flex-col gap-3 border-b border-line px-4 py-3.5 md:flex-row md:items-center md:justify-between md:px-6">
                  <div>
                    <h3 className="text-[15px] font-semibold tracking-tight text-ink">Risultati</h3>
                    <p className="text-xs text-muted">
                      <span className="font-semibold tabular-nums text-ink">{filteredResults.length}</span>{' '}
                      visibili
                      {resultsTotal > filteredResults.length ? (
                        <>
                          {' '}
                          di <span className="tabular-nums">{resultsTotal}</span>
                        </>
                      ) : null}
                      {selected.size > 0 ? (
                        <>
                          {' '}
                          · <span className="tabular-nums">{selected.size}</span> selezionate
                        </>
                      ) : null}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                    <label className="inline-flex items-center gap-2 text-sm text-ink">
                      <input
                        type="checkbox"
                        checked={onlyPhone}
                        onChange={(e) => setOnlyPhone(e.target.checked)}
                        className="rounded border-line"
                      />
                      Solo telefono
                    </label>
                    <label className="inline-flex items-center gap-2 text-sm text-ink">
                      <input
                        type="checkbox"
                        checked={hideDiscarded}
                        onChange={(e) => setHideDiscarded(e.target.checked)}
                        className="rounded border-line"
                      />
                      Nascondi scartate
                    </label>
                  </div>
                </div>

                {!activeSearch?.auto_add_to_companies ? (
                  <div className="flex flex-wrap gap-2 border-b border-line bg-canvas/50 px-4 py-3 md:px-6">
                    <Button
                      disabled={selected.size === 0 || addResults.isPending}
                      loading={addResults.isPending}
                      onClick={() => void addResults.mutateAsync([...selected]).catch(() => undefined)}
                    >
                      Aggiungi selezionate
                    </Button>
                    <Button
                      variant="secondary"
                      disabled={selected.size === 0 || discardResults.isPending}
                      loading={discardResults.isPending}
                      onClick={() =>
                        void discardResults.mutateAsync({ ids: [...selected], discarded: true }).catch(() => undefined)
                      }
                    >
                      Scarta selezionate
                    </Button>
                    <Button variant="ghost" disabled={selectableIds.length === 0} onClick={togglePage}>
                      {selectableIds.every((id) => selected.has(id)) && selectableIds.length > 0
                        ? 'Deseleziona tutte'
                        : 'Seleziona tutte'}
                    </Button>
                  </div>
                ) : null}

                <div className="p-0">
                  {resultsQuery.isError ? (
                    <div className="p-4 md:p-6">
                      <EmptyState
                        title="Impossibile caricare i risultati"
                        description={errorMessage(resultsQuery.error)}
                        action={<Button onClick={() => void resultsQuery.refetch()}>Riprova</Button>}
                      />
                    </div>
                  ) : resultsQuery.isPending && !resultsQuery.data ? (
                    <div className="flex justify-center py-16">
                      <Spinner className="h-8 w-8 text-primary-600" />
                    </div>
                  ) : filteredResults.length === 0 ? (
                    <div className="p-4 md:p-6">
                      <EmptyState
                        title={running ? 'Ricerca in corso…' : 'Nessun risultato'}
                        description={
                          running
                            ? 'I primi risultati appariranno a breve.'
                            : 'Prova altre parole chiave o un’altra provincia.'
                        }
                      />
                    </div>
                  ) : (
                    <ResultsTable
                      rows={filteredResults}
                      selected={selected}
                      onToggle={toggleRow}
                      onTogglePage={togglePage}
                      selectableIds={selectableIds}
                      selectable={!activeSearch?.auto_add_to_companies}
                    />
                  )}
                  {resultsQuery.hasNextPage ? (
                    <div className="border-t border-line px-4 py-3 md:px-6">
                      <Button
                        variant="secondary"
                        loading={resultsQuery.isFetchingNextPage}
                        onClick={loadMoreResults}
                      >
                        Carica altre
                      </Button>
                    </div>
                  ) : null}
                </div>
              </div>
            ) : null}
          </>
        )}
      </div>

      <Modal
        open={confirmOpen}
        title="Conferma ricerca"
        description="La ricerca copre tutti i comuni della provincia, a lotti, fino al tetto impostato."
        onClose={() => !startSearch.isPending && setConfirmOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmOpen(false)} disabled={startSearch.isPending}>
              Annulla
            </Button>
            <Button
              loading={startSearch.isPending}
              disabled={!estimate || estimate.comuni < 1}
              onClick={() => void launchSearch().catch(() => undefined)}
            >
              Conferma e avvia
            </Button>
          </>
        }
      >
        {estimateMutation.isPending && !estimate ? (
          <div className="flex justify-center py-8">
            <Spinner className="h-8 w-8 text-primary-600" />
          </div>
        ) : estimate ? (
          <div className="space-y-3 text-sm">
            <p>
              <span className="font-medium text-ink">
                {selectedProvince ? `${selectedProvince.code} · ${selectedProvince.name}` : 'Nessuna provincia'}
              </span>
              <span className="text-muted">
                {' '}
                · tutti i comuni della provincia
                {selectedProvince ? ` (${selectedProvince.region})` : ''}
              </span>
            </p>
            <p className="text-muted">Parole chiave: {keywords.join(', ')}</p>
            <p className="text-muted">
              Modalità: {autoAdd ? 'inserimento automatico in companies' : 'revisione manuale'}
            </p>
            <div className="rounded-xl border border-line bg-canvas px-3 py-3">
              <p>
                {estimate.comuni} comuni × {estimate.keywords} parole ={' '}
                <strong className="tabular-nums">{estimate.queries}</strong> richieste
              </p>
              <p className="mt-1">Costo indicativo: {formatEur(estimate.estimated_cost_eur)}</p>
              <p className="mt-1">Tetto confermato: {Math.max(maxRequests, estimate.queries)}</p>
            </div>
          </div>
        ) : (
          <p className="text-sm text-muted">Impossibile calcolare la stima.</p>
        )}
      </Modal>

      <Modal
        open={cancelOpen}
        title="Annulla questo lotto"
        description="Cancella solo le aziende di QUESTO lotto ancora libere. Non tocca le altre ricerche."
        onClose={() => !cancelBatch.isPending && setCancelOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setCancelOpen(false)} disabled={cancelBatch.isPending}>
              Chiudi
            </Button>
            <Button
              variant="danger"
              loading={cancelBatch.isPending}
              disabled={!activeSearch?.import_batch_id}
              onClick={() => {
                if (!activeSearch?.import_batch_id) return
                void cancelBatch
                  .mutateAsync(activeSearch.import_batch_id)
                  .then(() => setCancelOpen(false))
                  .catch(() => undefined)
              }}
            >
              Conferma annullamento
            </Button>
          </>
        }
      >
        <div className="space-y-2 text-sm text-muted">
          <p>
            Vengono eliminate solo le aziende di questo import senza assegnazione e senza chiamate.
          </p>
          <p>
            Le aziende già prese in carico o chiamate restano. I lotti di altre ricerche non vengono
            toccati.
          </p>
        </div>
      </Modal>

      <Modal
        open={deleteSearchId !== null}
        title="Elimina storico ricerca"
        description="Rimuove solo la scheda ricerca e i risultati Google. Le aziende già salvate restano in anagrafica."
        onClose={() => !deleteSearch.isPending && setDeleteSearchId(null)}
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setDeleteSearchId(null)}
              disabled={deleteSearch.isPending}
            >
              Annulla
            </Button>
            <Button
              variant="danger"
              loading={deleteSearch.isPending}
              disabled={!deleteSearchId}
              onClick={() => {
                if (!deleteSearchId) return
                const id = deleteSearchId
                void deleteSearch
                  .mutateAsync(id)
                  .then(() => {
                    if (activeId === id) setActiveId(null)
                    setDeleteSearchId(null)
                  })
                  .catch(() => undefined)
              }}
            >
              Elimina storico
            </Button>
          </>
        }
      >
        <p className="text-sm text-muted">
          Questa azione non cancella le card in “Tutte le aziende” o “Le mie aziende”.
        </p>
      </Modal>
    </section>
  )
}

function CoverageCards({
  coverage,
  job,
  activeSearch,
  usedCost,
}: {
  coverage: ReturnType<typeof useSearchCoverage>['data']
  job: ReturnType<typeof useSearchJob>['data']
  activeSearch: PlacesSearch
  usedCost: number
}) {
  const items = [
    {
      label: 'Comuni',
      value: `${coverage?.comuni_done ?? job?.comuni_done ?? 0}/${coverage?.comuni_total ?? job?.comuni_total ?? '—'}`,
    },
    {
      label: 'Celle sature',
      value: String(coverage?.cells_saturo ?? job?.saturated_cells ?? 0),
    },
    {
      label: 'Celle dense',
      value: String(coverage?.cells_dense ?? 0),
    },
    {
      label: 'Richieste',
      value: `${activeSearch.actual_requests}/${activeSearch.max_requests}`,
    },
    {
      label: 'Costo',
      value: formatEur(usedCost),
    },
  ]

  return (
    <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-3 lg:grid-cols-5">
      {items.map((item) => (
        <div key={item.label} className="bg-canvas px-3 py-3">
          <p className="text-[11px] font-medium uppercase tracking-wide text-muted">{item.label}</p>
          <p className="mt-1 text-sm font-semibold tabular-nums text-ink">{item.value}</p>
        </div>
      ))}
    </div>
  )
}

function RegionReportBlock({ searchId }: { searchId: string }) {
  const [report, setReport] = useState<RegionSearchReport | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    setError(null)
    void getRegionSearchReport(searchId)
      .then((r) => {
        if (!cancelled) setReport(r)
      })
      .catch((err) => {
        if (!cancelled) setError(errorMessage(err))
      })
    return () => {
      cancelled = true
    }
  }, [searchId])

  if (error) {
    return <p className="mt-3 text-sm text-danger-fg">{error}</p>
  }
  if (!report) {
    return (
      <div className="mt-3 flex justify-center py-4">
        <Spinner className="h-5 w-5 text-primary-600" />
      </div>
    )
  }

  return (
    <div className="mt-4 rounded-xl border border-line bg-canvas px-4 py-3">
      <h3 className="text-sm font-semibold text-ink">Report copertura</h3>
      <dl className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
        <div className="flex justify-between gap-2">
          <dt className="text-muted">Comuni completati</dt>
          <dd className="font-medium tabular-nums text-ink">
            {report.comuni_completati}/{report.comuni_totali}
          </dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-muted">Celle dense</dt>
          <dd className="font-medium tabular-nums text-ink">{report.celle_dense}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-muted">Aziende nuove</dt>
          <dd className="font-medium tabular-nums text-ink">{report.aziende_nuove}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-muted">Doppioni scartati</dt>
          <dd className="font-medium tabular-nums text-ink">{report.doppioni_scartati}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-muted">Richieste Google</dt>
          <dd className="font-medium tabular-nums text-ink">{report.richieste_google}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-muted">Costo stimato</dt>
          <dd className="font-medium tabular-nums text-ink">
            {formatEur(report.costo_stimato_eur)}
          </dd>
        </div>
      </dl>
      {report.celle_dense_dettaglio.length > 0 ? (
        <ul className="mt-3 max-h-32 space-y-1 overflow-y-auto text-xs text-muted">
          {report.celle_dense_dettaglio.map((c, i) => (
            <li key={`${c.comune}-${i}`}>
              {c.comune} ({c.province}) — grezzi {c.n_risultati}
              {c.note ? ` · ${c.note}` : ''}
            </li>
          ))}
        </ul>
      ) : null}
      {report.errori_celle.length > 0 ? (
        <ul className="mt-3 max-h-32 space-y-1 overflow-y-auto text-xs text-danger-fg">
          {report.errori_celle.map((e, i) => (
            <li key={`${e.comune}-${i}`}>
              {e.comune ?? 'Cella'}: {e.error ?? 'Errore'}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

function FinalSummary({ summary }: { summary: BatchSummary }) {
  return (
    <div className="mt-4 rounded-xl border border-success-dot/25 bg-success-bg/40 px-4 py-3">
      <h3 className="text-sm font-semibold text-ink">Riepilogo lotto</h3>
      <dl className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
        <div className="flex justify-between gap-2">
          <dt className="text-muted">Comuni</dt>
          <dd className="font-medium tabular-nums text-ink">
            {summary.comuni_done}/{summary.comuni_total}
          </dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-muted">Trovate</dt>
          <dd className="font-medium tabular-nums text-ink">{summary.found}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-muted">Nuove inserite</dt>
          <dd className="font-medium tabular-nums text-ink">{summary.inserted}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-muted">Doppioni scartati</dt>
          <dd className="font-medium tabular-nums text-ink">{summary.duplicates_safe}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-muted">Dubbi</dt>
          <dd className="font-medium tabular-nums text-ink">{summary.duplicates_doubtful}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-muted">Senza telefono</dt>
          <dd className="font-medium tabular-nums text-ink">{summary.without_phone}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-muted">Richieste</dt>
          <dd className="font-medium tabular-nums text-ink">{summary.requests}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-muted">Costo stimato</dt>
          <dd className="font-medium tabular-nums text-ink">{formatEur(summary.estimated_cost_eur)}</dd>
        </div>
      </dl>
    </div>
  )
}

function ResultBadges({ row }: { row: SearchResultRow }) {
  return (
    <div className="flex flex-wrap gap-1">
      {row.is_duplicate_in_db ? <Badge variant="warning">Doppione sicuro</Badge> : null}
      {row.possible_duplicate ? (
        <Badge variant="violet">
          {row.similar_company_id ? (
            <Link to={`/aziende?q=${encodeURIComponent(row.name)}`} className="underline">
              Possibile doppione
            </Link>
          ) : (
            'Possibile doppione'
          )}
        </Badge>
      ) : null}
      {row.added_company_id ? <Badge variant="success">Aggiunta</Badge> : null}
      {row.discarded ? <Badge variant="quiet">Scartata</Badge> : null}
    </div>
  )
}

function ResultsTable({
  rows,
  selected,
  onToggle,
  onTogglePage,
  selectableIds,
  selectable,
}: {
  rows: SearchResultRow[]
  selected: Set<string>
  onToggle: (id: string) => void
  onTogglePage: () => void
  selectableIds: string[]
  selectable: boolean
}) {
  const allOn = selectable && selectableIds.length > 0 && selectableIds.every((id) => selected.has(id))

  return (
    <>
      <ul className="divide-y divide-line md:hidden">
        {rows.map((row) => {
          const canSelect =
            selectable && !row.discarded && !row.added_company_id && !row.is_duplicate_in_db
          return (
            <li
              key={row.id}
              className={`px-4 py-3.5 ${row.discarded ? 'opacity-50' : ''} ${
                row.added_company_id ? 'bg-success-bg/40' : ''
              }`}
            >
              <div className="flex items-start gap-3">
                {selectable ? (
                  <input
                    type="checkbox"
                    className="mt-1 h-5 w-5 shrink-0"
                    checked={selected.has(row.id)}
                    disabled={!canSelect}
                    onChange={() => onToggle(row.id)}
                    aria-label={`Seleziona ${row.name}`}
                  />
                ) : null}
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-ink">{row.name}</p>
                  {row.address ? (
                    <p className="mt-0.5 text-xs text-muted line-clamp-2">{row.address}</p>
                  ) : null}
                  <p className="mt-1.5 tabular-nums text-[15px] text-ink">
                    {row.phone || <span className="text-muted">Senza telefono</span>}
                  </p>
                  <p className="mt-0.5 text-xs text-muted">
                    {row.city}
                    {row.province ? ` (${row.province})` : ''}
                  </p>
                  <div className="mt-2">
                    <ResultBadges row={row} />
                  </div>
                </div>
              </div>
            </li>
          )
        })}
      </ul>

      <div className="hidden overflow-x-auto md:block">
        <table className="min-w-full text-left text-sm">
          <thead className="border-b border-line bg-canvas/80 text-xs uppercase tracking-wide text-muted">
            <tr>
              {selectable ? (
                <th className="px-3 py-3">
                  <input
                    type="checkbox"
                    checked={allOn}
                    onChange={onTogglePage}
                    disabled={selectableIds.length === 0}
                    aria-label="Seleziona tutte"
                  />
                </th>
              ) : null}
              <th className="px-3 py-3 font-medium">Azienda</th>
              <th className="px-3 py-3 font-medium">Telefono</th>
              <th className="px-3 py-3 font-medium">Città</th>
              <th className="px-3 py-3 font-medium">Note</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const canSelect =
                selectable && !row.discarded && !row.added_company_id && !row.is_duplicate_in_db
              return (
                <tr
                  key={row.id}
                  className={`border-b border-line/70 last:border-0 ${row.discarded ? 'opacity-50' : ''} ${
                    row.added_company_id ? 'bg-success-bg/40' : ''
                  }`}
                >
                  {selectable ? (
                    <td className="px-3 py-3 align-top">
                      <input
                        type="checkbox"
                        checked={selected.has(row.id)}
                        disabled={!canSelect}
                        onChange={() => onToggle(row.id)}
                        aria-label={`Seleziona ${row.name}`}
                      />
                    </td>
                  ) : null}
                  <td className="px-3 py-3 align-top">
                    <p className="font-medium text-ink">{row.name}</p>
                    {row.address ? (
                      <p className="mt-0.5 max-w-xs text-xs text-muted line-clamp-2">{row.address}</p>
                    ) : null}
                  </td>
                  <td className="px-3 py-3 align-top tabular-nums text-ink">
                    {row.phone || <span className="text-muted">—</span>}
                  </td>
                  <td className="px-3 py-3 align-top text-muted">
                    {row.city}
                    {row.province ? ` (${row.province})` : ''}
                  </td>
                  <td className="px-3 py-3 align-top">
                    <ResultBadges row={row} />
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </>
  )
}

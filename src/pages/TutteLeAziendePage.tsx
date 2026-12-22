import { useEffect, useMemo, useState } from 'react'
import { CallQueueFilters } from '../components/calls/CallQueueFilters'
import { PageHeader } from '../components/layout/PageHeader'
import { Button } from '../components/ui/Button'
import { EmptyState } from '../components/ui/EmptyState'
import { Spinner } from '../components/ui/Spinner'
import { useClaimCompanies, useCompanyGeoOptions, usePool } from '../hooks/useCalls'
import { useDebouncedValue } from '../hooks/useDebouncedValue'
import { useDashboardStats } from '../hooks/useDashboard'
import { useProfile } from '../hooks/useProfile'
import { CLAIM_LIMIT } from '../lib/api'
import { errorMessage } from '../lib/validators'

const PAGE_SIZE = 25

export function TutteLeAziendePage() {
  const { profile, loading } = useProfile()
  const stats = useDashboardStats(profile)
  const claim = useClaimCompanies(profile)

  const [query, setQuery] = useState('')
  const debouncedQuery = useDebouncedValue(query, 300)
  const [region, setRegion] = useState('')
  const [province, setProvince] = useState('')
  const [city, setCity] = useState('')
  const [pageCount, setPageCount] = useState(1)

  const params = useMemo(
    () => ({
      query: debouncedQuery.trim() || undefined,
      region: region || undefined,
      province: province || undefined,
      city: city || undefined,
      offset: 0,
      limit: pageCount * PAGE_SIZE,
    }),
    [debouncedQuery, region, province, city, pageCount],
  )

  const pool = usePool(profile, params)
  const geoQuery = useCompanyGeoOptions(profile, region || undefined, province || undefined)

  useEffect(() => {
    setPageCount(1)
  }, [debouncedQuery, region, province, city])

  const companies = pool.data?.companies ?? []
  const total = pool.data?.total ?? 0
  const hasMore = companies.length < total
  const regions = geoQuery.data?.regions ?? []
  const provinces = geoQuery.data?.provinces ?? []
  const cities = geoQuery.data?.cities ?? []

  const isAdmin = profile?.role === 'admin'
  const claimedCount = stats.data?.claimedCount ?? 0
  const claimLimit = stats.data?.claimLimit ?? CLAIM_LIMIT
  const slots = Math.max(0, claimLimit - claimedCount)
  const noSlots = !isAdmin && slots === 0
  const busy = claim.isPending

  const claimOne = (id: string) => {
    if (noSlots || busy) return
    claim.mutate([id])
  }

  const firstLoad = pool.isPending && !pool.data
  const refreshing = pool.isFetching && Boolean(pool.data)

  if (loading || !profile || firstLoad) {
    return (
      <section>
        <PageHeader title="Tutte le aziende" />
        <div className="flex justify-center py-24">
          <Spinner className="h-8 w-8 text-primary-600" />
        </div>
      </section>
    )
  }

  if (pool.isError) {
    return (
      <section>
        <PageHeader
          title="Tutte le aziende"
          description="Scegli le aziende libere da prendere in carico."
        />
        <EmptyState
          title="Impossibile caricare le aziende"
          description={errorMessage(pool.error)}
          action={<Button onClick={() => void pool.refetch()}>Riprova</Button>}
        />
      </section>
    )
  }

  return (
    <section className="overflow-x-hidden pb-8">
      <PageHeader
        title="Tutte le aziende"
        description="Pool delle aziende libere (non ancora assegnate). Le nuove ricerche aggiungono qui; non cancellano quelle già presenti."
      />

      <div className="lg:hidden">
        <CallQueueFilters
          collapsible
          query={query}
          region={region}
          province={province}
          city={city}
          regions={regions}
          provinces={provinces}
          cities={cities}
          onQuery={setQuery}
          onRegion={setRegion}
          onProvince={setProvince}
          onCity={setCity}
        />
      </div>
      <div className="hidden lg:block">
        <CallQueueFilters
          query={query}
          region={region}
          province={province}
          city={city}
          regions={regions}
          provinces={provinces}
          cities={cities}
          onQuery={setQuery}
          onRegion={setRegion}
          onProvince={setProvince}
          onCity={setCity}
        />
      </div>

      {noSlots ? (
        <p className="mb-4 rounded-xl bg-warning-bg px-3 py-2.5 text-[15px] text-warning-fg" role="status">
          Hai raggiunto il limite di {claimLimit} aziende in carico. Chiudine o rilasciane alcune da “Le mie
          aziende” prima di prenderne altre.
        </p>
      ) : isAdmin ? (
        <p className="mb-3 text-sm text-muted">In carico a te: {claimedCount}</p>
      ) : (
        <p className="mb-3 text-sm text-muted">
          Slot disponibili: {slots} · In carico {claimedCount}/{claimLimit}
        </p>
      )}

      {total === 0 ? (
        <EmptyState title="Nessuna azienda libera" description="Prova ad allentare i filtri o attendi nuove ricerche." />
      ) : (
        <>
          <p className="mb-3 text-sm text-muted">
            Mostro {companies.length} di {total}
          </p>
          <div
            className={`grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3 xl:gap-3 ${refreshing ? 'opacity-60' : ''}`}
          >
            {companies.map((company) => {
              const location = [company.city, company.province ? `(${company.province})` : null]
                .filter(Boolean)
                .join(' ')
              const meta = [location || null, company.region || null].filter(Boolean).join(' · ')
              return (
                <article key={company.id} className="card-surface flex flex-col gap-3 p-4">
                  <div className="min-w-0">
                    <h2 className="truncate text-[16px] font-semibold tracking-tight text-ink">
                      {company.name}
                    </h2>
                    {meta ? <p className="mt-0.5 text-sm text-muted">{meta}</p> : null}
                    <p className="mt-1 text-sm text-muted">
                      Dipendenti:{' '}
                      <span className="tabular-nums text-ink">
                        {company.employees != null ? company.employees : '—'}
                      </span>
                    </p>
                  </div>
                  <Button
                    className="w-full"
                    disabled={noSlots || busy}
                    loading={busy && claim.variables?.length === 1 && claim.variables[0] === company.id}
                    onClick={() => claimOne(company.id)}
                  >
                    Prendi in carico
                  </Button>
                </article>
              )
            })}
          </div>
          {hasMore ? (
            <div className="mt-4 flex justify-center">
              <Button variant="secondary" onClick={() => setPageCount((n) => n + 1)}>
                Carica altre
              </Button>
            </div>
          ) : null}
        </>
      )}
    </section>
  )
}

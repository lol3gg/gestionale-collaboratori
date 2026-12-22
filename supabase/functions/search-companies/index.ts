import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'
import {
  approxMinSideMeters,
  GooglePlacesProvider,
  MIN_CELL_SIDE_M,
  PlacesAuthError,
  PlacesNetworkError,
  PlacesQuotaError,
  splitBBoxIntoQuadrants,
} from './providers/googlePlaces.ts'
import { filterEdiliziaPlaces } from './providers/ediliziaFilter.ts'
import { filterEsteticiPlaces } from './providers/esteticiFilter.ts'
import type { BBox, NormalizedPlace, SearchProvider } from './providers/types.ts'

class DailyQuotaPauseError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'DailyQuotaPauseError'
  }
}

const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const BATCH_SIZE = 5
const REGION_CODES: Record<string, string> = {
  IT: 'IT',
  CH: 'CH',
  FR: 'FR',
  DE: 'DE',
  AT: 'AT',
  ES: 'ES',
}

type StartBody = {
  action: 'start'
  country: string
  /** Una o più regioni: tutti i comuni di ciascuna. */
  regions: string[]
  /** Opzionale: se vuoto, prende tutti i comuni delle regioni. */
  provinces: string[]
  /** Opzionale: se presente, solo questi comuni (paesi). */
  comune_ids: string[]
  keywords: string[]
  max_requests: number
  estimated_queries: number
  estimated_cost_eur: number
  auto_add: boolean
  name?: string
  settore_id: string
}

type ProcessBody = { action: 'process'; search_id: string }
type PauseBody = { action: 'pause'; search_id: string }
type ResumeBody = { action: 'resume'; search_id: string }
type CancelBody = { action: 'cancel'; search_id: string }
type TickBody = { action: 'tick' }
type ActionBody = StartBody | ProcessBody | PauseBody | ResumeBody | CancelBody | TickBody

type ComuneRow = {
  id: string
  name: string
  province: string
  region: string
  country: string
  population: number | null
  bbox_sw_lat: number
  bbox_sw_lng: number
  bbox_ne_lat: number
  bbox_ne_lng: number
}

type CellRow = {
  id: string
  job_id: string
  search_id: string
  comune_id: string
  keyword: string
  level: number
  bbox_sw_lat: number
  bbox_sw_lng: number
  bbox_ne_lat: number
  bbox_ne_lng: number
  status: string
  n_risultati: number
  n_nuovi: number
  comuni?: { name: string; province: string; region: string; country: string; population: number | null } | null
}

function json(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readString(record: Record<string, unknown>, key: string): string | null {
  const value = record[key]
  return typeof value === 'string' ? value : null
}

function readNumber(record: Record<string, unknown>, key: string): number | null {
  const value = record[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function readStringArray(record: Record<string, unknown>, key: string): string[] | null {
  const value = record[key]
  if (!Array.isArray(value)) return null
  const out: string[] = []
  for (const item of value) {
    if (typeof item !== 'string') return null
    const trimmed = item.trim()
    if (trimmed) out.push(trimmed)
  }
  return out
}

function parseBody(raw: unknown): { ok: true; value: ActionBody } | { ok: false; error: string } {
  if (!isRecord(raw)) return { ok: false, error: 'Richiesta non valida' }
  const action = readString(raw, 'action')

  if (action === 'start') {
    const country = (readString(raw, 'country') ?? 'IT').trim().toUpperCase()
    let regions = readStringArray(raw, 'regions')
    const singleRegion = (readString(raw, 'region') ?? '').trim()
    if ((!regions || regions.length === 0) && singleRegion) regions = [singleRegion]
    const provinces = readStringArray(raw, 'provinces') ?? []
    const comuneIds = readStringArray(raw, 'comune_ids') ?? []
    const keywords = readStringArray(raw, 'keywords')
    const maxRequests = readNumber(raw, 'max_requests')
    const estimatedQueries = readNumber(raw, 'estimated_queries')
    const estimatedCost = readNumber(raw, 'estimated_cost_eur')
    const name = readString(raw, 'name')?.trim()
    const autoAdd = raw.auto_add === true
    const settoreId = readString(raw, 'settore_id')?.trim() ?? ''
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(settoreId)) {
      return { ok: false, error: 'Settore non valido' }
    }

    if (!regions || regions.length === 0) return { ok: false, error: 'Seleziona almeno una regione' }
    if (!keywords || keywords.length === 0) return { ok: false, error: 'Inserisci almeno una parola chiave' }
    if (maxRequests === null || maxRequests < 1) {
      return { ok: false, error: 'Imposta un tetto massimo di richieste valido' }
    }
    if (estimatedQueries === null || estimatedQueries < 1) {
      return { ok: false, error: 'Stima richieste non valida' }
    }
    if (estimatedQueries > maxRequests) {
      return {
        ok: false,
        error: `La stima (${estimatedQueries} richieste) supera il tetto massimo (${maxRequests}). Riduci regioni/parole chiave o alza il tetto.`,
      }
    }

    return {
      ok: true,
      value: {
        action: 'start',
        country: 'IT',
        regions,
        provinces: provinces.map((p) => p.toUpperCase()),
        comune_ids: comuneIds,
        keywords,
        max_requests: Math.floor(maxRequests),
        estimated_queries: Math.floor(estimatedQueries),
        estimated_cost_eur: estimatedCost ?? 0,
        auto_add: autoAdd,
        name: name || undefined,
        settore_id: settoreId,
      },
    }
  }

  if (action === 'process' || action === 'pause' || action === 'resume' || action === 'cancel') {
    const searchId = readString(raw, 'search_id')
    if (!searchId) return { ok: false, error: 'search_id mancante' }
    return { ok: true, value: { action, search_id: searchId } }
  }

  if (action === 'tick') {
    return { ok: true, value: { action: 'tick' } }
  }

  return { ok: false, error: 'Azione non supportata' }
}

function enqueueContinue(supabaseUrl: string, serviceKey: string, searchId: string): void {
  const cronSecret = Deno.env.get('SEARCH_CRON_SECRET') ?? serviceKey
  const url = `${supabaseUrl}/functions/v1/search-companies`
  // Fire-and-forget: riprende il job senza dipendere dal browser
  void fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
      'x-cron-secret': cronSecret,
    },
    body: JSON.stringify({ action: 'process', search_id: searchId }),
  }).catch((err) => console.error('search-companies: enqueueContinue', err))
}

async function withAutoContinue(
  response: Response,
  supabaseUrl: string,
  serviceKey: string,
): Promise<Response> {
  try {
    const body = (await response.clone().json()) as Record<string, unknown>
    const searchId = typeof body.search_id === 'string' ? body.search_id : null
    const done = body.done === true
    const paused = body.paused === true
    const status = typeof body.job_status === 'string' ? body.job_status : ''
    if (
      searchId &&
      !done &&
      !paused &&
      (status === 'running' || status === 'queued')
    ) {
      enqueueContinue(supabaseUrl, serviceKey, searchId)
    }
  } catch {
    // ignore parse errors
  }
  return response
}

/** Check + bump atomici in una sola RPC SQL. */
async function consumePlacesQuota(
  admin: SupabaseClient,
  needed: number,
): Promise<{ ok: true; used: number; limit: number } | { ok: false; error: string; used: number; limit: number }> {
  const { data, error } = await admin.rpc('consume_places_quota', { p_needed: needed })
  if (error) {
    return { ok: false, error: `Quota: ${error.message}`, used: 0, limit: 0 }
  }
  if (!isRecord(data)) {
    return { ok: false, error: 'Risposta quota non valida', used: 0, limit: 0 }
  }
  const used = Number(data.used ?? 0)
  const limit = Number(data.limit ?? 0)
  if (data.ok === true) return { ok: true, used, limit }
  return {
    ok: false,
    error: typeof data.error === 'string' ? data.error : 'Limite giornaliero richieste raggiunto.',
    used,
    limit,
  }
}

function makeBeforeRequest(admin: SupabaseClient, counters: { batch: number; search: number; max: number }) {
  return async () => {
    if (counters.search + counters.batch >= counters.max) {
      throw new DailyQuotaPauseError(`Tetto job di ${counters.max} richieste raggiunto.`)
    }
    const q = await consumePlacesQuota(admin, 1)
    if (!q.ok) throw new DailyQuotaPauseError(q.error)
    counters.batch += 1
  }
}

async function existingPlaceIds(
  admin: SupabaseClient,
  ids: string[],
  settoreId: string,
): Promise<Set<string>> {
  const found = new Set<string>()
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100)
    const { data } = await admin
      .from('companies')
      .select('google_place_id')
      .eq('settore_id', settoreId)
      .in('google_place_id', chunk)
    for (const row of data ?? []) {
      if (typeof row.google_place_id === 'string') found.add(row.google_place_id)
    }
  }
  return found
}

function searchName(regions: string[], provinces: string[], keywords: string[]): string {
  const kw = keywords.slice(0, 2).join(', ')
  const more = keywords.length > 2 ? ` +${keywords.length - 2}` : ''
  const area = provinces.length > 0 ? `${regions.join(', ')} · ${provinces.join(',')}` : regions.join(', ')
  return `${area} · ${kw}${more}`.slice(0, 120)
}

async function finalizeBatchIfAny(admin: SupabaseClient, searchId: string): Promise<Record<string, unknown> | null> {
  const { data: search } = await admin
    .from('searches')
    .select('import_batch_id')
    .eq('id', searchId)
    .maybeSingle()
  const batchId = search?.import_batch_id as string | null
  if (!batchId) return null
  const { data, error } = await admin.rpc('finalize_import_batch', { p_batch_id: batchId })
  if (error) {
    console.error('search-companies: finalize batch fallito', error.message)
    return null
  }
  return isRecord(data) ? data : null
}

function cellBBox(cell: CellRow): BBox {
  return {
    swLat: cell.bbox_sw_lat,
    swLng: cell.bbox_sw_lng,
    neLat: cell.bbox_ne_lat,
    neLng: cell.bbox_ne_lng,
  }
}

/** Inserisce risultati via SQL: normalize_phone + dedupe su indici (niente load tabella). */
async function insertNewResults(
  admin: SupabaseClient,
  searchId: string,
  places: NormalizedPlace[],
): Promise<{ inserted: number; newUnique: number; resultIds: string[]; safeDupes: number }> {
  if (places.length === 0) return { inserted: 0, newUnique: 0, resultIds: [], safeDupes: 0 }

  const payload = places.map((place) => ({
    google_place_id: place.google_place_id || null,
    name: place.name,
    phone: place.phone,
    website: place.website,
    address: place.address,
    city: place.city,
    province: place.province,
    region: place.region,
    country: place.country,
    business_status: place.business_status,
  }))

  const { data, error } = await admin.rpc('insert_search_places', {
    p_search_id: searchId,
    p_places: payload,
  })
  if (error) throw new Error(`Salvataggio risultati fallito: ${error.message}`)
  if (!isRecord(data)) return { inserted: 0, newUnique: 0, resultIds: [], safeDupes: 0 }

  const rawIds = Array.isArray(data.result_ids) ? data.result_ids : []
  const resultIds = rawIds.filter((id): id is string => typeof id === 'string')

  return {
    inserted: Number(data.inserted ?? 0),
    newUnique: Number(data.new_unique ?? 0),
    resultIds,
    safeDupes: Number(data.safe_dupes ?? 0),
  }
}

async function autoIngestResults(
  admin: SupabaseClient,
  resultIds: string[],
  batchId: string | null,
): Promise<void> {
  if (!batchId || resultIds.length === 0) return
  const { error } = await admin.rpc('ingest_search_results_to_companies', {
    p_ids: resultIds,
    p_batch_id: batchId,
  })
  if (error) {
    console.error('search-companies: auto-ingest fallito', error.message)
  }
}

async function refreshJobCoverage(admin: SupabaseClient, jobId: string, searchId: string): Promise<{
  pending: number
  saturated: number
  dense: number
  comuniTotal: number
  comuniDone: number
  resultsCount: number
}> {
  const { count: pending } = await admin
    .from('search_cells')
    .select('id', { count: 'exact', head: true })
    .eq('job_id', jobId)
    .eq('status', 'da_fare')

  const { count: saturated } = await admin
    .from('search_cells')
    .select('id', { count: 'exact', head: true })
    .eq('job_id', jobId)
    .eq('status', 'saturo')

  const { count: dense } = await admin
    .from('search_cells')
    .select('id', { count: 'exact', head: true })
    .eq('job_id', jobId)
    .eq('status', 'cella_densa')

  const { data: level0 } = await admin
    .from('search_cells')
    .select('comune_id')
    .eq('job_id', jobId)
    .eq('level', 0)
  const comuniIds = [...new Set((level0 ?? []).map((r) => r.comune_id as string))]
  const comuniTotal = comuniIds.length

  let comuniDone = 0
  if (comuniIds.length > 0) {
    const { data: pendingByComune } = await admin
      .from('search_cells')
      .select('comune_id')
      .eq('job_id', jobId)
      .eq('status', 'da_fare')
    const pendingSet = new Set((pendingByComune ?? []).map((r) => r.comune_id as string))
    comuniDone = comuniIds.filter((id) => !pendingSet.has(id)).length
  }

  const { count: resultsCount } = await admin
    .from('search_results')
    .select('id', { count: 'exact', head: true })
    .eq('search_id', searchId)

  await admin
    .from('search_jobs')
    .update({
      pending_cells: pending ?? 0,
      saturated_cells: saturated ?? 0,
      comuni_total: comuniTotal,
      comuni_done: comuniDone,
      completed_queries: comuniDone,
      total_queries: comuniTotal,
      updated_at: new Date().toISOString(),
    })
    .eq('id', jobId)

  await admin
    .from('searches')
    .update({ results_count: resultsCount ?? 0 })
    .eq('id', searchId)

  return {
    pending: pending ?? 0,
    saturated: saturated ?? 0,
    dense: dense ?? 0,
    comuniTotal,
    comuniDone,
    resultsCount: resultsCount ?? 0,
  }
}

async function buildPauseSummary(admin: SupabaseClient, jobId: string, reason: string): Promise<string> {
  const { count: pending } = await admin
    .from('search_cells')
    .select('id', { count: 'exact', head: true })
    .eq('job_id', jobId)
    .eq('status', 'da_fare')
  const { data: uncovered } = await admin
    .from('search_cells')
    .select('comune_id, comuni(name)')
    .eq('job_id', jobId)
    .eq('status', 'da_fare')
  const names = [
    ...new Set(
      (uncovered ?? [])
        .map((r) => {
          const c = r.comuni as { name?: string } | { name?: string }[] | null
          if (Array.isArray(c)) return c[0]?.name
          return c?.name
        })
        .filter((n): n is string => Boolean(n)),
    ),
  ]
  const sample = names.slice(0, 8).join(', ')
  const more = names.length > 8 ? ` (+${names.length - 8})` : ''
  return `${reason} Mancano ${pending ?? 0} celle. Comuni scoperti: ${names.length}${sample ? ` — ${sample}${more}` : ''}.`
}

async function createInitialCells(
  admin: SupabaseClient,
  jobId: string,
  searchId: string,
  comuni: ComuneRow[],
  keywords: string[],
): Promise<number> {
  // Una cella geografica per comune: le keyword vengono applicate tutte in processBatch
  const sorted = [...comuni].sort((a, b) => {
    const pa = a.population ?? 9_999_999
    const pb = b.population ?? 9_999_999
    if (pa !== pb) return pa - pb
    return a.name.localeCompare(b.name, 'it')
  })

  const label = keywords.join(' · ').slice(0, 200) || '__all__'
  const rows = []
  for (const comune of sorted) {
    if (
      comune.bbox_sw_lat == null ||
      comune.bbox_sw_lng == null ||
      comune.bbox_ne_lat == null ||
      comune.bbox_ne_lng == null
    ) {
      continue
    }
    rows.push({
      job_id: jobId,
      search_id: searchId,
      comune_id: comune.id,
      keyword: label,
      level: 0,
      bbox_sw_lat: comune.bbox_sw_lat,
      bbox_sw_lng: comune.bbox_sw_lng,
      bbox_ne_lat: comune.bbox_ne_lat,
      bbox_ne_lng: comune.bbox_ne_lng,
      status: 'da_fare',
    })
  }

  if (rows.length === 0) return 0

  for (let i = 0; i < rows.length; i += 200) {
    const chunk = rows.slice(i, i + 200)
    const { error } = await admin.from('search_cells').insert(chunk)
    if (error) throw new Error(`Creazione celle fallita: ${error.message}`)
  }
  return rows.length
}

async function processBatch(
  admin: SupabaseClient,
  provider: SearchProvider,
  searchId: string,
  jobId: string,
): Promise<Response> {
  const { data: search, error: searchErr } = await admin
    .from('searches')
    .select(
      'id, country, region, regions, provinces, keywords, max_requests, actual_requests, results_count, status, auto_add_to_companies, import_batch_id, settore_id',
    )
    .eq('id', searchId)
    .maybeSingle()
  if (searchErr || !search) return json({ error: 'Ricerca non trovata' }, 404)

  const autoAdd = Boolean(search.auto_add_to_companies)
  const batchId = (search.import_batch_id as string | null) ?? null
  const settoreId = typeof search.settore_id === 'string' ? search.settore_id : ''
  if (!settoreId) return json({ error: 'Ricerca senza settore' }, 400)
  const { data: settoreRow } = await admin.from('settori').select('slug').eq('id', settoreId).maybeSingle()
  const ediliziaOnly = settoreRow?.slug === 'edilizia'
  const esteticiOnly = settoreRow?.slug === 'centri-estetici'

  const { data: job, error: jobErr } = await admin.from('search_jobs').select('*').eq('id', jobId).maybeSingle()
  if (jobErr || !job) return json({ error: 'Job non trovato' }, 404)

  if (['completed', 'failed', 'cancelled', 'paused'].includes(job.status as string)) {
    return json({
      ok: true,
      search_id: searchId,
      job_status: job.status,
      done: job.status === 'completed' || job.status === 'failed' || job.status === 'cancelled',
      paused: job.status === 'paused' || job.status === 'paused_limit',
    })
  }

  // paused_limit can be resumed via resume action; process alone shouldn't continue
  if (job.status === 'paused_limit') {
    return json({
      ok: true,
      search_id: searchId,
      job_status: 'paused_limit',
      done: false,
      paused: true,
      error: job.pause_summary ?? job.error_message,
    })
  }

  const country = (search.country as string) || 'IT'
  const regionCode = REGION_CODES[country] ?? 'IT'
  const maxRequests = search.max_requests as number
  let searchRequests = search.actual_requests as number
  let resultsCount = search.results_count as number

  await admin.from('search_jobs').update({ status: 'running', updated_at: new Date().toISOString() }).eq('id', jobId)
  await admin.from('searches').update({ status: 'running' }).eq('id', searchId)

  // Prendi N celle da_fare: comuni piccoli prima (via join population), livello basso prima
  const { data: pendingCells, error: cellsErr } = await admin
    .from('search_cells')
    .select(
      'id, job_id, search_id, comune_id, keyword, level, bbox_sw_lat, bbox_sw_lng, bbox_ne_lat, bbox_ne_lng, status, n_risultati, n_nuovi, comuni(name, province, region, country, population)',
    )
    .eq('job_id', jobId)
    .eq('status', 'da_fare')
    .order('level', { ascending: true })
    .limit(BATCH_SIZE * 3)

  if (cellsErr) return json({ error: 'Impossibile caricare le celle' }, 500)

  const cells = ((pendingCells ?? []) as unknown as CellRow[]).sort((a, b) => {
    const pa = a.comuni?.population ?? 9_999_999
    const pb = b.comuni?.population ?? 9_999_999
    if (pa !== pb) return pa - pb
    if (a.level !== b.level) return a.level - b.level
    return a.keyword.localeCompare(b.keyword)
  }).slice(0, BATCH_SIZE)

  if (cells.length === 0) {
    const cov = await refreshJobCoverage(admin, jobId, searchId)
    await admin
      .from('search_jobs')
      .update({
        status: 'completed',
        pause_summary: null,
        error_message: null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', jobId)
    await admin
      .from('searches')
      .update({
        status: 'completed',
        actual_requests: searchRequests,
        results_count: cov.resultsCount,
        completed_at: new Date().toISOString(),
        error_message: null,
      })
      .eq('id', searchId)

    const summary = await finalizeBatchIfAny(admin, searchId)

    return json({
      ok: true,
      search_id: searchId,
      job_status: 'completed',
      done: true,
      request_count: searchRequests,
      results_count: cov.resultsCount,
      comuni_done: cov.comuniDone,
      comuni_total: cov.comuniTotal,
      cells_pending: 0,
      cells_saturo: cov.saturated,
      cells_dense: cov.dense,
      summary: summary ?? undefined,
    })
  }

  const keywords = Array.isArray(search.keywords)
    ? (search.keywords as string[]).map((k) => String(k).trim()).filter(Boolean)
    : []
  if (keywords.length === 0) {
    return json({ error: 'Nessuna parola chiave sulla ricerca' }, 400)
  }

  const counters = { batch: 0, search: searchRequests, max: maxRequests }
  const beforeRequest = makeBeforeRequest(admin, counters)
  let pauseReason: string | null = null

  for (const cell of cells) {
    if (counters.search + counters.batch >= maxRequests) {
      pauseReason = `Tetto job di ${maxRequests} richieste raggiunto.`
      break
    }

    const comuneName = cell.comuni?.name ?? ''
    const bbox = cellBBox(cell)
    const locationHint = {
      city: comuneName,
      province: cell.comuni?.province ?? '',
      region: cell.comuni?.region ?? '',
      country: cell.comuni?.country || country,
    }

    try {
      const merged = new Map<string, NormalizedPlace>()
      let cellRequests = 0
      let maxRaw = 0
      let anySaturated = false

      for (const kw of keywords) {
        const started = counters.batch
        const result = await provider.search(kw, {
          languageCode: 'it',
          regionCode,
          maxPages: 3,
          locationRestriction: bbox,
          locationHint,
          beforeRequest,
          ediliziaFocus: ediliziaOnly,
        })
        cellRequests += counters.batch - started
        maxRaw = Math.max(maxRaw, result.rawCount)
        if (result.saturated) anySaturated = true
        for (const place of result.places) {
          if (!merged.has(place.google_place_id)) merged.set(place.google_place_id, place)
        }
      }

      if (ediliziaOnly || esteticiOnly) {
        const keepPlaces = ediliziaOnly
          ? filterEdiliziaPlaces([...merged.values()])
          : filterEsteticiPlaces([...merged.values()])
        const keep = new Set(keepPlaces.map((place) => place.google_place_id))
        for (const id of merged.keys()) {
          if (!keep.has(id)) merged.delete(id)
        }
      }

      // Telefono/dettagli solo per place_id non già in companies
      const allIds = [...merged.keys()]
      const known = await existingPlaceIds(admin, allIds, settoreId)
      const enriched: NormalizedPlace[] = []
      for (const [id, cheap] of merged) {
        if (known.has(id)) {
          enriched.push(cheap)
          continue
        }
        try {
          const started = counters.batch
          const detailed = await provider.getPlaceDetails(id, {
            languageCode: 'it',
            regionCode,
            locationHint,
            beforeRequest,
          })
          cellRequests += counters.batch - started
          enriched.push(detailed ?? cheap)
        } catch (detailErr) {
          if (detailErr instanceof DailyQuotaPauseError) throw detailErr
          // Dettaglio fallito: tieni il risultato economico
          enriched.push(cheap)
        }
      }

      const accepted = ediliziaOnly
        ? filterEdiliziaPlaces(enriched)
        : esteticiOnly
          ? filterEsteticiPlaces(enriched)
          : enriched

      const { inserted, newUnique, resultIds } = await insertNewResults(admin, searchId, accepted)
      resultsCount += inserted

      if (autoAdd && resultIds.length > 0) {
        await autoIngestResults(admin, resultIds, batchId)
      }

      if (anySaturated) {
        const sideM = approxMinSideMeters(bbox)
        if (sideM < MIN_CELL_SIDE_M) {
          await admin
            .from('search_cells')
            .update({
              status: 'cella_densa',
              n_risultati: maxRaw,
              n_nuovi: newUnique,
              request_count: cellRequests,
              processed_at: new Date().toISOString(),
              error_message: `Cella densa (lato ~${Math.round(sideM)} m, grezzi ${maxRaw})`,
            })
            .eq('id', cell.id)
        } else {
          const quads = splitBBoxIntoQuadrants(bbox)
          const childRows = quads.map((q) => ({
            job_id: jobId,
            search_id: searchId,
            comune_id: cell.comune_id,
            keyword: cell.keyword,
            level: cell.level + 1,
            bbox_sw_lat: q.swLat,
            bbox_sw_lng: q.swLng,
            bbox_ne_lat: q.neLat,
            bbox_ne_lng: q.neLng,
            status: 'da_fare',
            parent_cell_id: cell.id,
          }))
          const { error: childErr } = await admin.from('search_cells').insert(childRows)
          if (childErr) throw new Error(`Suddivisione cella fallita: ${childErr.message}`)
          await admin
            .from('search_cells')
            .update({
              status: 'saturo',
              n_risultati: maxRaw,
              n_nuovi: newUnique,
              request_count: cellRequests,
              processed_at: new Date().toISOString(),
              error_message: null,
            })
            .eq('id', cell.id)
        }
      } else {
        await admin
          .from('search_cells')
          .update({
            status: 'fatto',
            n_risultati: maxRaw,
            n_nuovi: newUnique,
            request_count: cellRequests,
            processed_at: new Date().toISOString(),
            error_message: null,
          })
          .eq('id', cell.id)
      }
    } catch (err) {
      if (err instanceof DailyQuotaPauseError) {
        pauseReason = err.message
        // Riporta cella a da_fare se era in elaborazione senza update status
        break
      }

      const message =
        err instanceof PlacesQuotaError || err instanceof PlacesAuthError || err instanceof PlacesNetworkError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Errore sconosciuto'

      await admin
        .from('search_cells')
        .update({
          status: 'errore',
          error_message: message,
          processed_at: new Date().toISOString(),
        })
        .eq('id', cell.id)

      if (err instanceof PlacesQuotaError || err instanceof PlacesAuthError) {
        const summary = await buildPauseSummary(admin, jobId, message)
        await admin
          .from('search_jobs')
          .update({
            status: 'paused_limit',
            request_count: (job.request_count as number) + counters.batch,
            error_message: message,
            last_error: message,
            pause_summary: summary,
            updated_at: new Date().toISOString(),
          })
          .eq('id', jobId)
        await admin
          .from('searches')
          .update({
            status: 'paused_limit',
            actual_requests: searchRequests + counters.batch,
            results_count: resultsCount,
            error_message: summary,
          })
          .eq('id', searchId)

        return json({
          ok: false,
          error: summary,
          search_id: searchId,
          job_status: 'paused_limit',
          done: false,
          paused: true,
        })
      }
    }
  }

  const batchRequests = counters.batch

  searchRequests += batchRequests
  const cov = await refreshJobCoverage(admin, jobId, searchId)

  await admin
    .from('search_jobs')
    .update({
      request_count: (job.request_count as number) + batchRequests,
      updated_at: new Date().toISOString(),
    })
    .eq('id', jobId)

  if (pauseReason) {
    const summary = `${pauseReason} Completati ${cov.comuniDone}/${cov.comuniTotal} comuni. Celle pendenti: ${cov.pending}. Celle sature: ${cov.saturated}.`
    await admin
      .from('search_jobs')
      .update({
        status: 'paused_limit',
        error_message: pauseReason,
        pause_summary: summary,
        updated_at: new Date().toISOString(),
      })
      .eq('id', jobId)
    await admin
      .from('searches')
      .update({
        status: 'paused_limit',
        actual_requests: searchRequests,
        results_count: cov.resultsCount,
        error_message: summary,
      })
      .eq('id', searchId)

    return json({
      ok: true,
      search_id: searchId,
      job_status: 'paused_limit',
      done: false,
      paused: true,
      error: summary,
      request_count: searchRequests,
      results_count: cov.resultsCount,
      comuni_done: cov.comuniDone,
      comuni_total: cov.comuniTotal,
      cells_pending: cov.pending,
      cells_saturo: cov.saturated,
      cells_dense: cov.dense,
    })
  }

  if (cov.pending === 0) {
    await admin
      .from('search_jobs')
      .update({
        status: 'completed',
        pause_summary: null,
        error_message: null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', jobId)
    await admin
      .from('searches')
      .update({
        status: 'completed',
        actual_requests: searchRequests,
        results_count: cov.resultsCount,
        completed_at: new Date().toISOString(),
        error_message: null,
      })
      .eq('id', searchId)

    const summary = await finalizeBatchIfAny(admin, searchId)

    return json({
      ok: true,
      search_id: searchId,
      job_status: 'completed',
      done: true,
      request_count: searchRequests,
      results_count: cov.resultsCount,
      comuni_done: cov.comuniDone,
      comuni_total: cov.comuniTotal,
      cells_pending: 0,
      cells_saturo: cov.saturated,
      cells_dense: cov.dense,
      summary: summary ?? undefined,
    })
  }

  await admin.from('searches').update({ actual_requests: searchRequests, results_count: cov.resultsCount }).eq('id', searchId)

  return json({
    ok: true,
    search_id: searchId,
    job_status: 'running',
    done: false,
    request_count: searchRequests,
    results_count: cov.resultsCount,
    comuni_done: cov.comuniDone,
    comuni_total: cov.comuniTotal,
    cells_pending: cov.pending,
    cells_saturo: cov.saturated,
    cells_dense: cov.dense,
  })
}

async function assertCallerSector(
  admin: SupabaseClient,
  userId: string,
  settoreId: string,
): Promise<string | null> {
  const { data: settore, error } = await admin
    .from('settori')
    .select('id, attivo')
    .eq('id', settoreId)
    .maybeSingle()
  if (error || !settore || settore.attivo !== true) return 'Settore non attivo'
  const { data: profile, error: profileError } = await admin
    .from('profiles')
    .select('role, active')
    .eq('id', userId)
    .maybeSingle()
  if (profileError || !profile?.active) return 'Account non attivo'
  if (profile.role === 'admin') return null
  const { data: link, error: linkError } = await admin
    .from('collaboratore_settori')
    .select('user_id')
    .eq('user_id', userId)
    .eq('settore_id', settoreId)
    .maybeSingle()
  if (linkError || !link) return 'Settore non assegnato'
  return null
}

async function keywordsBelongToSector(
  admin: SupabaseClient,
  settoreId: string,
  requested: string[],
): Promise<string | null> {
  const { data, error } = await admin
    .from('settore_keywords')
    .select('keywords')
    .eq('settore_id', settoreId)
    .maybeSingle()
  if (error) return 'Impossibile leggere le parole chiave del settore'
  const allowed = new Set(
    (Array.isArray(data?.keywords) ? data.keywords : [])
      .map((item: unknown) => (typeof item === 'string' ? item.trim().toLowerCase() : ''))
      .filter(Boolean),
  )
  if (requested.some((keyword) => !allowed.has(keyword.toLowerCase()))) {
    return 'Parola chiave non prevista per questo settore'
  }
  return null
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'Metodo non consentito' }, 405)

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
    let placesKey = Deno.env.get('GOOGLE_PLACES_API_KEY') ?? ''

    if (!supabaseUrl || !serviceKey || !anonKey) {
      return json({ error: 'Configurazione del server incompleta' }, 500)
    }

    let payload: unknown
    try {
      payload = await req.json()
    } catch {
      return json({ error: 'Richiesta non valida' }, 400)
    }
    const parsed = parseBody(payload)
    if (!parsed.ok) return json({ error: parsed.error }, 400)

    const cronSecret = Deno.env.get('SEARCH_CRON_SECRET') ?? ''
    const headerSecret = req.headers.get('x-cron-secret') ?? ''
    const authHeader = req.headers.get('Authorization') ?? ''
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice('Bearer '.length).trim() : ''
    const isCron =
      (Boolean(cronSecret) && headerSecret === cronSecret) ||
      (Boolean(token) && token === serviceKey && (parsed.value.action === 'tick' || parsed.value.action === 'process'))

    const admin = createClient(supabaseUrl, serviceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    })

    if (!placesKey) {
      const { data: settingRow } = await admin
        .from('app_settings')
        .select('value')
        .eq('key', 'google_places_api_key')
        .maybeSingle()
      const raw = settingRow?.value
      if (typeof raw === 'string' && raw.trim()) placesKey = raw.trim()
      else if (raw && typeof raw === 'object' && 'key' in (raw as Record<string, unknown>)) {
        const k = (raw as Record<string, unknown>).key
        if (typeof k === 'string') placesKey = k.trim()
      } else if (typeof raw === 'string') {
        // jsonb string already unwrapped by client
      } else if (raw != null) {
        const asText = String(raw).replace(/^"|"$/g, '').trim()
        if (asText) placesKey = asText
      }
    }
    let callerId: string | null = null
    if (!isCron) {
      if (!token) return json({ error: 'Non autenticato' }, 401)
      const authClient = createClient(supabaseUrl, anonKey, {
        global: { headers: { Authorization: `Bearer ${token}` } },
        auth: { autoRefreshToken: false, persistSession: false },
      })
      const { data: userData, error: userError } = await authClient.auth.getUser(token)
      if (userError || !userData.user) return json({ error: 'Non autenticato' }, 401)
      callerId = userData.user.id

      const { data: callerRow, error: callerError } = await admin
        .from('profiles')
        .select('role, active')
        .eq('id', callerId)
        .maybeSingle()
      if (callerError) {
        console.error('search-companies: lettura profilo fallita')
        return json({ error: 'Errore imprevisto. Riprova.' }, 500)
      }
      if (!callerRow || callerRow.role !== 'admin' || !callerRow.active) {
        return json({ error: 'Operazione riservata agli amministratori attivi' }, 403)
      }
      if ('search_id' in parsed.value) {
        const { data: owned } = await admin
          .from('searches')
          .select('settore_id')
          .eq('id', parsed.value.search_id)
          .maybeSingle()
        if (!owned || typeof owned.settore_id !== 'string') return json({ error: 'Ricerca non trovata' }, 404)
        const denied = await assertCallerSector(admin, callerId, owned.settore_id)
        if (denied) return json({ error: denied }, 403)
      }
      if (parsed.value.action === 'start') {
        const denied = await assertCallerSector(admin, callerId, parsed.value.settore_id)
        if (denied) return json({ error: denied }, 403)
        const keywordError = await keywordsBelongToSector(admin, parsed.value.settore_id, parsed.value.keywords)
        if (keywordError) return json({ error: keywordError }, 400)
      }
    }

    if (!placesKey) {
      return json({ error: 'Chiave Google Places non configurata sul server' }, 500)
    }

    const provider: SearchProvider = new GooglePlacesProvider(placesKey)

    if (parsed.value.action === 'tick') {
      if (!isCron) return json({ error: 'Tick riservato al cron' }, 403)
      const { data: jobs } = await admin
        .from('search_jobs')
        .select('id, search_id, status')
        .in('status', ['queued', 'running'])
        .order('updated_at', { ascending: true })
        .limit(5)
      const results = []
      for (const job of jobs ?? []) {
        const res = await processBatch(admin, provider, job.search_id as string, job.id as string)
        await withAutoContinue(res, supabaseUrl, serviceKey)
        results.push({ search_id: job.search_id, status: res.status })
      }
      return json({ ok: true, processed: results.length, jobs: results })
    }

    if (parsed.value.action === 'cancel') {
      if (isCron) return json({ error: 'Cancel richiede admin' }, 403)
      const searchId = parsed.value.search_id
      const { data: job } = await admin.from('search_jobs').select('id, status').eq('search_id', searchId).maybeSingle()
      if (!job) return json({ error: 'Job non trovato' }, 404)
      await admin
        .from('search_jobs')
        .update({
          status: 'cancelled',
          error_message: 'Annullata dall’admin',
          updated_at: new Date().toISOString(),
        })
        .eq('id', job.id)
      await admin
        .from('searches')
        .update({ status: 'cancelled', error_message: 'Annullata dall’admin' })
        .eq('id', searchId)
      await admin
        .from('search_cells')
        .update({ status: 'errore', error_message: 'Job annullato' })
        .eq('job_id', job.id)
        .eq('status', 'da_fare')
      return json({ ok: true, search_id: searchId, job_status: 'cancelled', done: true })
    }

    if (parsed.value.action === 'pause') {
      const searchId = parsed.value.search_id
      const { data: job } = await admin.from('search_jobs').select('id, status').eq('search_id', searchId).maybeSingle()
      if (!job) return json({ error: 'Job non trovato' }, 404)
      if (job.status !== 'running' && job.status !== 'queued') {
        return json({ ok: true, search_id: searchId, job_status: job.status, paused: true })
      }
      await admin
        .from('search_jobs')
        .update({ status: 'paused', updated_at: new Date().toISOString() })
        .eq('id', job.id)
      await admin.from('searches').update({ status: 'paused' }).eq('id', searchId)
      return json({ ok: true, search_id: searchId, job_status: 'paused', paused: true, done: false })
    }

    if (parsed.value.action === 'resume') {
      const searchId = parsed.value.search_id
      const { data: job } = await admin.from('search_jobs').select('id, status').eq('search_id', searchId).maybeSingle()
      if (!job) return json({ error: 'Job non trovato' }, 404)
      if (job.status !== 'paused' && job.status !== 'paused_limit') {
        return json({ error: 'Il job non è in pausa' }, 400)
      }
      await admin
        .from('search_jobs')
        .update({
          status: 'queued',
          pause_summary: null,
          error_message: null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', job.id)
      await admin
        .from('searches')
        .update({ status: 'queued', error_message: null })
        .eq('id', searchId)
      return await withAutoContinue(
        await processBatch(admin, provider, searchId, job.id),
        supabaseUrl,
        serviceKey,
      )
    }

    if (parsed.value.action === 'start') {
      if (isCron || !callerId) return json({ error: 'Start richiede admin' }, 403)
      const input = parsed.value
      const sectorError = await assertCallerSector(admin, callerId, input.settore_id)
      if (sectorError) return json({ error: sectorError }, 403)
      const keywordError = await keywordsBelongToSector(admin, input.settore_id, input.keywords)
      if (keywordError) return json({ error: keywordError }, 400)

      const { data: activeId } = await admin.rpc('find_active_region_search', {
        p_regions: input.regions,
        p_provinces: input.provinces.length ? input.provinces : null,
      })
      if (typeof activeId === 'string' && activeId) {
        const { data: existingSearch } = await admin
          .from('searches')
          .select('settore_id')
          .eq('id', activeId)
          .maybeSingle()
        const sameSector = existingSearch?.settore_id === input.settore_id
        const { data: existingJob } = sameSector
          ? await admin.from('search_jobs').select('id, status').eq('search_id', activeId).maybeSingle()
          : { data: null }
        if (existingJob && (existingJob.status === 'queued' || existingJob.status === 'running')) {
          return await withAutoContinue(
            await processBatch(admin, provider, activeId, existingJob.id as string),
            supabaseUrl,
            serviceKey,
          )
        }
        if (existingJob && (existingJob.status === 'paused' || existingJob.status === 'paused_limit')) {
          await admin
            .from('search_jobs')
            .update({
              status: 'queued',
              pause_summary: null,
              error_message: null,
              updated_at: new Date().toISOString(),
            })
            .eq('id', existingJob.id)
          await admin.from('searches').update({ status: 'queued', error_message: null }).eq('id', activeId)
          return await withAutoContinue(
            await processBatch(admin, provider, activeId, existingJob.id as string),
            supabaseUrl,
            serviceKey,
          )
        }
      }

      let comuniQuery = admin
        .from('comuni')
        .select(
          'id, name, province, region, country, population, bbox_sw_lat, bbox_sw_lng, bbox_ne_lat, bbox_ne_lng',
        )
        .eq('country', 'IT')
        .in('region', input.regions)
        .not('bbox_sw_lat', 'is', null)
        .order('population', { ascending: true, nullsFirst: false })

      if (input.comune_ids.length > 0) {
        comuniQuery = comuniQuery.in('id', input.comune_ids)
      } else if (input.provinces.length > 0) {
        comuniQuery = comuniQuery.in('province', input.provinces)
      }

      const { data: comuni, error: comuniErr } = await comuniQuery

      if (comuniErr) return json({ error: 'Impossibile caricare i comuni' }, 500)
      const loadedComuni = (comuni ?? []) as ComuneRow[]
      let comuniRows = loadedComuni
      const { data: coveredRaw } = await admin.rpc('comuni_coperti', {
        p_settore_id: input.settore_id,
      })
      const coveredIds = new Set(
        (Array.isArray(coveredRaw) ? coveredRaw : [])
          .map((row) => {
            if (!isRecord(row)) return null
            return typeof row.comune_id === 'string' ? row.comune_id : null
          })
          .filter((id): id is string => Boolean(id)),
      )
      if (coveredIds.size > 0) {
        comuniRows = comuniRows.filter((row) => !coveredIds.has(row.id))
      }
      if (comuniRows.length === 0) {
        return json({
          error:
            loadedComuni.length > 0
              ? 'Questa provincia è già stata cercata per intero.'
              : input.comune_ids.length > 0
                ? 'Nessun paese/comune valido tra quelli selezionati.'
                : input.provinces.length > 0
                  ? 'Nessun comune con area mappa per le province scelte.'
                  : 'Nessun comune con area mappa per le regioni scelte. Carica il seed comuni su Supabase.',
        }, 400)
      }

      // Stima minima: 1 Text Search per comune×keyword (pagine/dettagli possono aggiungere richieste)
      const cellEstimate = comuniRows.length * input.keywords.length
      if (cellEstimate > input.max_requests) {
        return json({
          error: `Servono almeno ${cellEstimate} richieste (comuni×parole) ma il tetto è ${input.max_requests}. Scegli meno paesi/parole chiave oppure alza il tetto.`,
        }, 400)
      }

      const name = input.name ?? searchName(input.regions, input.provinces, input.keywords)

      if (input.provinces.length > 0) {
        const codes = [...new Set(input.provinces.map((code) => code.trim().toUpperCase()).filter(Boolean))]
        const { data: lockedRows, error: lockErr } = await admin
          .from('province_search_locks')
          .select('province')
          .eq('settore_id', input.settore_id)
          .in('province', codes)
        if (!lockErr) {
          const locked = (lockedRows ?? [])
            .map((row) => (typeof row.province === 'string' ? row.province : ''))
            .filter(Boolean)
          if (locked.length > 0) {
            return json(
              {
                error: `La provincia ${locked.join(', ')} è già stata cercata e le aziende sono nel pool.`,
              },
              400,
            )
          }
        }
      }

      // Crea lotto import
      const { data: batchRow, error: batchErr } = await admin
        .from('import_batches')
        .insert({
          created_by: callerId,
          country: input.country,
          regions: input.regions,
          keywords: input.keywords,
          max_requests: input.max_requests,
          auto_add: input.auto_add,
          comuni_total: comuniRows.length,
          estimated_cost_eur: input.estimated_cost_eur,
          status: 'active',
          settore_id: input.settore_id,
        })
        .select('id')
        .single()
      if (batchErr || !batchRow) {
        console.error('search-companies: insert batch fallito')
        return json({ error: 'Impossibile creare il lotto di import' }, 500)
      }

      const { data: searchRow, error: insertErr } = await admin
        .from('searches')
        .insert({
          user_id: callerId,
          name,
          query: input.keywords.join(', '),
          country: input.country,
          region: input.regions[0] ?? null,
          regions: input.regions,
          province: input.provinces[0] ?? null,
          provinces: input.provinces,
          keywords: input.keywords,
          max_requests: input.max_requests,
          estimated_queries: input.estimated_queries,
          estimated_cost_eur: input.estimated_cost_eur,
          auto_add_to_companies: input.auto_add,
          import_batch_id: batchRow.id,
          settore_id: input.settore_id,
          status: 'queued',
        })
        .select('id')
        .single()
      if (insertErr || !searchRow) {
        const raw = insertErr?.message ?? ''
        console.error('search-companies: insert search fallito', raw)
        await admin.from('import_batches').delete().eq('id', batchRow.id)
        if (raw.toLowerCase().includes('già stata cercata')) {
          return json({ error: raw }, 400)
        }
        return json({ error: 'Impossibile creare la ricerca' }, 500)
      }

      await admin.from('import_batches').update({ search_id: searchRow.id }).eq('id', batchRow.id)

      const { data: jobRow, error: jobErr } = await admin
        .from('search_jobs')
        .insert({
          search_id: searchRow.id,
          status: 'queued',
          total_queries: comuniRows.length,
          comuni_total: comuniRows.length,
          batch_size: BATCH_SIZE,
        })
        .select('id')
        .single()
      if (jobErr || !jobRow) {
        console.error('search-companies: insert job fallito')
        await admin
          .from('searches')
          .update({ status: 'failed', error_message: 'Creazione job fallita' })
          .eq('id', searchRow.id)
        return json({ error: 'Impossibile creare il job di ricerca' }, 500)
      }

      try {
        const nCells = await createInitialCells(admin, jobRow.id, searchRow.id, comuniRows, input.keywords)
        if (nCells === 0) {
          await admin
            .from('searches')
            .update({ status: 'failed', error_message: 'Nessuna cella creata (bbox mancanti)' })
            .eq('id', searchRow.id)
          return json({ error: 'Nessuna cella creata: comuni senza bbox' }, 400)
        }
        await admin
          .from('search_jobs')
          .update({ pending_cells: nCells, updated_at: new Date().toISOString() })
          .eq('id', jobRow.id)
      } catch (e) {
        const msg = e instanceof Error ? e.message : 'Creazione celle fallita'
        await admin.from('searches').update({ status: 'failed', error_message: msg }).eq('id', searchRow.id)
        return json({ error: msg }, 500)
      }

      return await withAutoContinue(
        await processBatch(admin, provider, searchRow.id, jobRow.id),
        supabaseUrl,
        serviceKey,
      )
    }

    // process
    const searchId = parsed.value.search_id
    const { data: job } = await admin.from('search_jobs').select('id, status').eq('search_id', searchId).maybeSingle()
    if (!job) return json({ error: 'Job non trovato per questa ricerca' }, 404)
    return await withAutoContinue(
      await processBatch(admin, provider, searchId, job.id),
      supabaseUrl,
      serviceKey,
    )
  } catch (err) {
    console.error('search-companies: errore imprevisto', err instanceof Error ? err.message : 'unknown')
    return json({ error: 'Errore imprevisto. Riprova.' }, 500)
  }
})

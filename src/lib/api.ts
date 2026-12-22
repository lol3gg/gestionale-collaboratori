import { invokeAdminUsers } from './adminUsers'
import { ilikeContains, postgrestQuotedIlike } from './postgrest'
export { registerAccount } from './adminUsers'
import { CALL_TABS, CLOSED_CALL_TABS, emptyCallTabCounts, visibleTabCounts, type CallTab } from './calls'
import { isApprovalStatus, isRecord } from './guards'
import { mapCallLog, mapCompany, mapCompanyFromUnknown, type DbCompanyRow } from './mapCompany'
import { provinceName } from './provinces'
import { readActiveSettoreId } from './sector'
import { getSupabase } from './supabase'
import { mapAuthError, mapRpcError } from './validators'

/** Limite UI allineato a public.max_claimed_companies() (default 30). */
export const CLAIM_LIMIT = 30
import {
  type Actor,
  type AddExplanationExtraSlotInput,
  type BlockExplanationSlotInput,
  type BookExplanationInput,
  type CallLog,
  type CallOutcomeInput,
  type CallQueue,
  type Collaborator,
  type CollaboratorDraft,
  type Company,
  type CompanyDetails,
  type CompanyDraft,
  type CompanyListParams,
  type CompanyListResult,
  type CompanyNote,
  type CompanyStatus,
  type CreateCollaboratorInput,
  type DashboardStats,
  type DashboardViewer,
  type TeamCallStats,
  type TeamDayStat,
  type TeamPersonStats,
  type UserRole,
  type DuplicatePolicy,
  type ExplanationBlockedSlot,
  type ExplanationBooking,
  type ExplanationExtraSlot,
  type ImportCompanyRow,
  type ImportResult,
  type AddSearchResultsResult,
  type BatchSummary,
  type CancelBatchResult,
  type PlacesEstimate,
  type PlacesSearch,
  type RegionSearchReport,
  type SearchComuneOption,
  type SearchProvinceOption,
  type SearchCoverage,
  type SearchJob,
  type SearchResultRow,
  type SearchStatus,
  resolveItalyRegion,
} from '../types'

const COMPANY_SELECT = `
  id, name, phone, phone_e164, email, website, address, city, province, region, employees,
  status, assigned_to, callback_at, created_at,
  company_notes ( id, author_id, body, created_at, profiles ( full_name ) )
`

const CLOSED_STATUSES: CompanyStatus[] = ['accettato', 'pagato', 'rifiutato', 'numero_errato']

export const queryKeys = {
  collaborators: ['collaborators'] as const,
  notices: ['admin-notices'] as const,
  companies: (settoreId: string, params?: CompanyListParams | string) =>
    ['companies', settoreId, params ?? 'all'] as const,
  dashboard: (settoreId: string, userId: string, role: DashboardViewer['role']) =>
    ['dashboard', settoreId, userId, role] as const,
  teamStats: (settoreId: string, userId: string) => ['team-stats', settoreId, userId] as const,
  callQueue: (settoreId: string, userId: string, params?: unknown) =>
    ['call-queue', settoreId, userId, params ?? 'default'] as const,
  callLogs: (settoreId: string, companyId: string) => ['call-logs', settoreId, companyId] as const,
  bookings: (settoreId: string) => ['explanation-bookings', settoreId] as const,
  occupiedSlots: (from: string, to: string) => ['slot-occupati', from, to] as const,
  company: (settoreId: string, id: string) => ['company', settoreId, id] as const,
  extraSlots: ['explanation-extra-slots'] as const,
  blockedSlots: ['explanation-blocked-slots'] as const,
  searches: (settoreId: string) => ['searches', settoreId] as const,
  keywords: (settoreId: string) => ['keywords', settoreId] as const,
  searchProvinces: ['search-provinces'] as const,
  searchJob: (settoreId: string, searchId: string) => ['search-job', settoreId, searchId] as const,
  searchResults: (settoreId: string, searchId: string) => ['search-results', settoreId, searchId] as const,
  searchCoverage: (settoreId: string, searchId: string) => ['search-coverage', settoreId, searchId] as const,
  people: ['people-names'] as const,
  bookableCompanies: (settoreId: string, userId: string, search: string) =>
    ['bookable-companies', settoreId, userId, search] as const,
  companiesByIds: (ids: string) => ['companies-by-ids', ids] as const,
  companyGeo: (settoreId: string, region: string, province: string) =>
    ['company-geo', settoreId, region, province] as const,
}

function throwQuery(error: { message: string; code?: string } | null): asserts error is null {
  if (error) throw new Error(mapRpcError(error.message))
}

function allowEmptyOnBypass(_error: { message?: string; code?: string } | null): boolean {
  // Bypass ora usa JWT reale: non mascherare errori RLS/auth (liste “vuote” silenziose).
  return false
}

function db() {
  return getSupabase()
}

function sortColumn(key: CompanyListParams['sortKey']): string {
  switch (key) {
    case 'assignee':
      return 'assigned_to'
    case 'created_at':
      return 'created_at'
    case 'employees':
      return 'employees'
    case 'status':
      return 'status'
    case 'email':
      return 'email'
    case 'phone':
      return 'phone'
    case 'website':
      return 'website'
    case 'city':
      return 'city'
    case 'province':
      return 'province'
    case 'name':
    default:
      return 'name'
  }
}

function applyListFilters(query: any, filter: CompanyListParams) {
  let q = query
  if (filter.search?.trim()) {
    const term = postgrestQuotedIlike(filter.search.trim())
    q = q.or(
      `name.ilike.${term},city.ilike.${term},phone.ilike.${term},phone_e164.ilike.${term},email.ilike.${term}`,
    )
  }
  if (filter.status && filter.status !== 'all') {
    q = q.eq('status', filter.status)
  }
  if (filter.region && filter.region !== 'all') {
    q = q.eq('region', filter.region)
  }
  if (filter.province && filter.province !== 'all') {
    q = q.eq('province', filter.province)
  }
  if (filter.city && filter.city !== 'all') {
    q = q.eq('city', filter.city)
  }
  if (filter.assignee === 'none') {
    q = q.is('assigned_to', null)
  } else if (filter.assignee && filter.assignee !== 'all') {
    q = q.eq('assigned_to', filter.assignee)
  }
  if (filter.assigneeId) {
    q = q.eq('assigned_to', filter.assigneeId)
  }
  q = q.eq('settore_id', readActiveSettoreId())
  if (filter.phone === 'yes') {
    q = q.neq('phone', '')
  } else if (filter.phone === 'no') {
    q = q.eq('phone', '')
  }
  return q
}

function applyCallTabFilter(
  query: any,
  tab: CallTab,
  userId: string,
  role: Actor['role'],
  mineOnly = false,
) {
  let q = query
  const closedList = `(${CLOSED_STATUSES.map((s) => `"${s}"`).join(',')})`
  const onlyMine = mineOnly || role === 'collaboratore'
  if (CLOSED_CALL_TABS.includes(tab)) {
    q = q.eq('status', tab)
    if (onlyMine) q = q.eq('assigned_to', userId)
  } else if (tab === 'mie') {
    q = q.eq('assigned_to', userId).not('status', 'in', closedList)
  } else {
    if (tab === 'da_richiamare') {
      // Chi non risponde va richiamato: stessa scheda dei richiami fissati.
      q = q.in('status', ['da_richiamare', 'non_risponde'])
    } else {
      q = q.eq('status', 'da_chiamare')
    }
    if (onlyMine) {
      // Solo aziende già in carico (niente pool)
      q = q.eq('assigned_to', userId)
    } else {
      q = q.or(`assigned_to.is.null,assigned_to.neq.${userId}`)
    }
  }
  // Coda chiamate: solo con telefono
  if (!CLOSED_CALL_TABS.includes(tab)) {
    q = q.neq('phone', '')
  }
  return q
}

function applyGeoFilters(
  query: any,
  filters: { query?: string; region?: string; province?: string; city?: string },
) {
  let q = query
  if (filters.query?.trim()) q = q.ilike('name', ilikeContains(filters.query.trim()))
  if (filters.region) q = q.eq('region', filters.region)
  if (filters.province) q = q.eq('province', filters.province)
  if (filters.city) q = q.eq('city', filters.city)
  return q
}

async function countForTab(
  actor: Actor,
  tab: CallTab,
  filters: { query?: string; region?: string; province?: string; city?: string },
  mineOnly = false,
): Promise<number> {
  let q = db().from('companies').select('id', { count: 'exact', head: true }).eq('settore_id', readActiveSettoreId())
  q = applyCallTabFilter(q, tab, actor.id, actor.role, mineOnly)
  q = applyGeoFilters(q, filters)
  const { count, error } = await q
  if (allowEmptyOnBypass(error)) return 0
  throwQuery(error)
  return count ?? 0
}

async function fetchLogsForCompanies(companyIds: string[]): Promise<CallLog[]> {
  if (companyIds.length === 0) return []
  const { data, error } = await db()
    .from('call_logs')
    .select('id, company_id, user_id, outcome, note, callback_at, created_at')
    .in('company_id', companyIds)
    .order('created_at', { ascending: false })
  throwQuery(error)
  return (data ?? []).map(mapCallLog)
}

export async function getCompany(id: string): Promise<Company> {
  const { data, error } = await db()
    .from('companies')
    .select(COMPANY_SELECT)
    .eq('id', id)
    .eq('settore_id', readActiveSettoreId())
    .single()
  throwQuery(error)
  return mapCompany(data as unknown as DbCompanyRow)
}

export async function getCompanies(filter?: CompanyListParams | { assigneeId?: string }): Promise<CompanyListResult> {
  const params: CompanyListParams = { ...(filter ?? {}) }
  const paginated = typeof params.page === 'number' && typeof params.pageSize === 'number'

  let q = db().from('companies').select(COMPANY_SELECT, { count: 'exact' })
  q = applyListFilters(q, params)

  const sortKey = params.sortKey ?? 'name'
  const ascending = (params.sortDir ?? 'asc') === 'asc'
  q = q.order(sortColumn(sortKey), { ascending, nullsFirst: false })

  if (paginated) {
    const from = (params.page as number) * (params.pageSize as number)
    const to = from + (params.pageSize as number) - 1
    q = q.range(from, to)
  }

  const { data, error, count } = await q
  if (allowEmptyOnBypass(error)) return { companies: [], total: 0 }
  throwQuery(error)
  const companies = ((data ?? []) as unknown as DbCompanyRow[]).map(mapCompany)
  return { companies, total: count ?? companies.length }
}

export async function createCompany(input: CompanyDraft, actor: Actor): Promise<Company> {
  void actor
  const { data, error } = await db()
    .from('companies')
    .insert({
      name: input.name,
      phone: input.phone,
      email: input.email,
      website: input.website,
      address: input.address,
      city: input.city,
      province: input.province,
      region: input.region,
      employees: input.employees,
      status: input.status,
      assigned_to: input.assignee_id,
      settore_id: readActiveSettoreId(),
      callback_at: input.callback_at ?? null,
    })
    .select(COMPANY_SELECT)
    .single()
  throwQuery(error)
  return mapCompany(data as unknown as DbCompanyRow)
}

export async function updateCompany(id: string, details: CompanyDetails, actor: Actor): Promise<Company> {
  void actor
  const { data, error } = await db()
    .from('companies')
    .update({
      name: details.name,
      phone: details.phone,
      email: details.email,
      website: details.website,
      address: details.address,
      city: details.city,
      province: details.province,
      region: details.region,
      employees: details.employees,
    })
    .eq('id', id)
    .select(COMPANY_SELECT)
    .single()
  throwQuery(error)
  return mapCompany(data as unknown as DbCompanyRow)
}

export async function setCompanyStatus(id: string, status: CompanyStatus, actor: Actor): Promise<Company> {
  if (status === 'pagato') {
    const result = await recordCallOutcome(
      { companyId: id, outcome: 'pagato', note: null, callbackAt: null },
      actor,
    )
    return result.company
  }
  const patch: { status: CompanyStatus; callback_at?: null } = { status }
  if (status !== 'da_richiamare') patch.callback_at = null
  const { data, error } = await db()
    .from('companies')
    .update(patch)
    .eq('id', id)
    .select(COMPANY_SELECT)
    .single()
  throwQuery(error)
  return mapCompany(data as unknown as DbCompanyRow)
}

export async function assignCompany(id: string, assigneeId: string | null, actor: Actor): Promise<Company> {
  void actor
  const { data, error } = await db()
    .from('companies')
    .update({ assigned_to: assigneeId })
    .eq('id', id)
    .select(COMPANY_SELECT)
    .single()
  throwQuery(error)
  return mapCompany(data as unknown as DbCompanyRow)
}

export async function addCompanyNote(id: string, body: string, actor: Actor): Promise<CompanyNote> {
  const trimmed = body.trim()
  if (!trimmed) throw new Error('Inserisci una nota')
  const { data, error } = await db()
    .from('company_notes')
    .insert({ company_id: id, author_id: actor.id, body: trimmed })
    .select('id, author_id, body, created_at')
    .single()
  throwQuery(error)
  return {
    id: data.id,
    author_id: data.author_id,
    author_name: actor.full_name,
    body: data.body,
    created_at: data.created_at,
  }
}

export async function deleteCompanies(ids: string[], actor: Actor): Promise<void> {
  void actor
  if (ids.length === 0) return
  const { error } = await db().from('companies').delete().in('id', ids)
  throwQuery(error)
}

export async function bulkAssignCompanies(ids: string[], assigneeId: string | null, actor: Actor): Promise<void> {
  void actor
  if (ids.length === 0) return
  const { error } = await db().from('companies').update({ assigned_to: assigneeId }).in('id', ids)
  throwQuery(error)
}

export async function bulkSetCompanyStatus(
  ids: string[],
  status: CompanyStatus,
  actor: Actor,
): Promise<{ updated: number; failed: number }> {
  if (ids.length === 0) return { updated: 0, failed: 0 }
  if (status === 'pagato') {
    const results = await Promise.allSettled(
      ids.map((id) =>
        recordCallOutcome({ companyId: id, outcome: 'pagato', note: null, callbackAt: null }, actor),
      ),
    )
    const failed = results.filter((result) => result.status === 'rejected').length
    return { updated: ids.length - failed, failed }
  }
  const patch: { status: CompanyStatus; callback_at?: null } = { status }
  if (status !== 'da_richiamare') patch.callback_at = null
  const { error } = await db().from('companies').update(patch).in('id', ids)
  throwQuery(error)
  return { updated: ids.length, failed: 0 }
}

export async function importCompanies(
  rows: ImportCompanyRow[],
  policy: DuplicatePolicy,
  actor: Actor,
): Promise<ImportResult> {
  void actor
  const { data, error } = await db().rpc('import_companies', {
    p_rows: rows,
    p_policy: policy,
    p_settore_id: readActiveSettoreId(),
  })
  throwQuery(error)
  if (!isRecord(data)) throw new Error('Risposta import non valida')
  const errorsRaw = Array.isArray(data.errors) ? data.errors : []
  return {
    imported: typeof data.imported === 'number' ? data.imported : 0,
    updated: typeof data.updated === 'number' ? data.updated : 0,
    skipped: typeof data.skipped === 'number' ? data.skipped : 0,
    errors: errorsRaw.filter(isRecord).map((item) => {
      const row = item as Record<string, unknown>
      return {
        line: typeof row.line === 'number' ? row.line : 0,
        message: typeof row.message === 'string' ? row.message : 'Errore',
      }
    }),
  }
}

export type CallQueueParams = {
  tab: CallTab
  query?: string
  region?: string
  province?: string
  city?: string
  offset?: number
  limit?: number
  /** Solo aziende assegnate all’attore (Le mie aziende, anche admin). */
  mineOnly?: boolean
  /** Schede di cui calcolare il conteggio. Le altre restano a zero. */
  tabs?: CallTab[]
}

export type PoolParams = {
  query?: string
  region?: string
  province?: string
  city?: string
  offset?: number
  limit?: number
}

export type PoolResult = {
  companies: Company[]
  total: number
  regions: string[]
  provinces: string[]
  cities: string[]
}

export async function getPoolCompanies(params: PoolParams = {}): Promise<PoolResult> {
  const offset = params.offset ?? 0
  const limit = params.limit ?? 25
  const geo = {
    query: params.query,
    region: params.region,
    province: params.province,
    city: params.city,
  }
  const closedList = `(${CLOSED_STATUSES.map((s) => `"${s}"`).join(',')})`

  let q = db().from('companies').select(COMPANY_SELECT, { count: 'exact' })
  q = q
    .eq('settore_id', readActiveSettoreId())
    .is('assigned_to', null)
    .not('status', 'in', closedList)
    .neq('phone', '')
  q = applyGeoFilters(q, geo)
  q = q.order('name', { ascending: true }).range(offset, offset + limit - 1)

  const { data, error, count } = await q
  if (allowEmptyOnBypass(error)) {
    return { companies: [], total: 0, regions: [], provinces: [], cities: [] }
  }
  throwQuery(error)

  const companies = ((data ?? []) as unknown as DbCompanyRow[]).map(mapCompany)

  return {
    companies,
    total: count ?? companies.length,
    regions: [],
    provinces: [],
    cities: [],
  }
}

export async function getCallQueue(actor: Actor, params?: CallQueueParams): Promise<CallQueue> {
  const tab = params?.tab ?? 'da_chiamare'
  const offset = params?.offset ?? 0
  const limit = params?.limit ?? 25
  const mineOnly = Boolean(params?.mineOnly)
  const geo = {
    query: params?.query,
    region: params?.region,
    province: params?.province,
    city: params?.city,
  }

  const visibleTabs = params?.tabs?.length ? params.tabs : CALL_TABS.map((item) => item.id)
  const [counts, listResult] = await Promise.all([
    Promise.all(
      visibleTabs
        .filter((id) => id !== tab)
        .map(async (id) => {
          const count = await countForTab(actor, id, geo, mineOnly)
          return [id, count] as const
        }),
    ),
    (async () => {
      let q = db().from('companies').select(COMPANY_SELECT, { count: 'exact' }).eq('settore_id', readActiveSettoreId())
      q = applyCallTabFilter(q, tab, actor.id, actor.role, mineOnly)
      q = applyGeoFilters(q, geo)
      if (tab === 'da_richiamare') {
        // Scaduti (timestamp più bassi) per primi
        q = q.order('callback_at', { ascending: true, nullsFirst: false })
      } else {
        q = q.order('name', { ascending: true })
      }
      q = q.range(offset, offset + limit - 1)
      return q
    })(),
  ])

  const { data, error, count } = listResult
  if (allowEmptyOnBypass(error)) {
    return {
      companies: [],
      logs: [],
      total: 0,
      counts: emptyCallTabCounts(),
      regions: [],
      provinces: [],
      cities: [],
    }
  }
  throwQuery(error)

  const companies = ((data ?? []) as unknown as DbCompanyRow[]).map(mapCompany)
  const logs = await fetchLogsForCompanies(companies.map((c) => c.id))
  const fetched: Partial<Record<CallTab, number>> = {}
  for (const [id, value] of counts) fetched[id] = value
  const tabCounts = visibleTabCounts(visibleTabs, tab, fetched, count ?? companies.length)

  return {
    companies,
    logs,
    total: count ?? companies.length,
    counts: tabCounts,
    regions: [],
    provinces: [],
    cities: [],
  }
}

export async function getCompanyGeoOptions(
  region?: string,
  province?: string,
): Promise<{ regions: string[]; provinces: string[]; cities: string[] }> {
  const empty = { regions: [] as string[], provinces: [] as string[], cities: [] as string[] }
  const { data, error } = await db().rpc('company_geo_options', {
    p_settore_id: readActiveSettoreId(),
    p_region: region || null,
    p_province: province || null,
  })
  if (error) {
    if (allowEmptyOnBypass(error)) return empty
    throwQuery(error)
  }
  if (!isRecord(data)) return empty
  const regions = Array.isArray(data.regions) ? data.regions.map(String).filter(Boolean) : []
  const provinces = Array.isArray(data.provinces) ? data.provinces.map(String).filter(Boolean) : []
  const cities = Array.isArray(data.cities) ? data.cities.map(String).filter(Boolean) : []
  return {
    regions: uniqueSorted(regions),
    provinces: uniqueSorted(provinces),
    cities: uniqueSorted(cities),
  }
}

function uniqueSorted(values: string[]): string[] {
  return [...new Set(values.map((v) => v.trim()).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, 'it'),
  )
}

export async function getCallLogs(companyId: string, actor: Actor): Promise<CallLog[]> {
  void actor
  return fetchLogsForCompanies([companyId])
}

export async function recordCallOutcome(
  input: CallOutcomeInput,
  actor: Actor,
): Promise<{ company: Company; log: CallLog }> {
  void actor
  const { data, error } = await db().rpc('record_call_outcome', {
    p_company_id: input.companyId,
    p_outcome: input.outcome,
    p_note: input.note,
    p_callback_at: input.callbackAt,
  })
  throwQuery(error)
  if (!isRecord(data) || !isRecord(data.company) || !isRecord(data.log)) {
    throw new Error('Risposta non valida')
  }
  const company = mapCompanyFromUnknown(data.company)
  const full = await getCompany(company.id).catch(() => company)
  return { company: full, log: mapCallLog(data.log as Parameters<typeof mapCallLog>[0]) }
}

export async function undoCall(logId: string, actor: Actor): Promise<Company> {
  void actor
  const { data, error } = await db().rpc('undo_call', { p_log_id: logId })
  throwQuery(error)
  const mapped = mapCompanyFromUnknown(data)
  return getCompany(mapped.id).catch(() => mapped)
}

export async function claimCompany(id: string, actor: Actor): Promise<Company> {
  void actor
  const { data, error } = await db().rpc('claim_company', { p_id: id })
  throwQuery(error)
  const mapped = mapCompanyFromUnknown(data)
  return getCompany(mapped.id).catch(() => mapped)
}

export async function releaseCompany(id: string, actor: Actor): Promise<Company> {
  void actor
  const { data, error } = await db().rpc('release_company', { p_id: id })
  throwQuery(error)
  const mapped = mapCompanyFromUnknown(data)
  return getCompany(mapped.id).catch(() => mapped)
}

export async function getOccupiedSlots(fromIso: string, toIso: string): Promise<{ starts_at: string; ends_at: string }[]> {
  const { data, error } = await db().rpc('slot_occupati', { p_from: fromIso, p_to: toIso })
  throwQuery(error)
  return (data ?? []).map((row) => ({
    starts_at: String(row.starts_at),
    ends_at: String(row.ends_at),
  }))
}

export async function getExplanationBookings(): Promise<ExplanationBooking[]> {
  const { data, error } = await db()
    .from('explanation_bookings')
    .select('id, company_id, user_id, starts_at, ends_at, whatsapp_phone, created_at, settore_id, settori(colore)')
    .eq('settore_id', readActiveSettoreId())
    .order('starts_at', { ascending: true })
  throwQuery(error)
  return (data ?? []).map((row) => {
    const sector = row.settori
    const colore =
      sector && typeof sector === 'object' && 'colore' in sector && typeof sector.colore === 'string'
        ? sector.colore
        : null
    return {
      id: row.id,
      company_id: row.company_id,
      user_id: row.user_id,
      starts_at: row.starts_at,
      ends_at: row.ends_at,
      whatsapp_phone: row.whatsapp_phone,
      created_at: row.created_at,
      settore_id: row.settore_id,
      settore_colore: colore,
    }
  })
}

export async function getExplanationExtraSlots(): Promise<ExplanationExtraSlot[]> {
  const { data, error } = await db()
    .from('explanation_extra_slots')
    .select('id, day, start_min, created_at')
    .order('day', { ascending: true })
    .order('start_min', { ascending: true })
  throwQuery(error)
  return (data ?? []).map((row) => ({
    id: row.id,
    date_key: row.day,
    start_min: row.start_min,
    created_at: row.created_at,
  }))
}

export async function bookExplanation(input: BookExplanationInput, actor: Actor): Promise<ExplanationBooking> {
  void actor
  const { data, error } = await db().rpc('book_explanation', {
    p_company_id: input.companyId,
    p_starts_at: input.startsAt,
    p_whatsapp: input.whatsapp,
  })
  throwQuery(error)
  return data as ExplanationBooking
}

export async function moveExplanation(bookingId: string, startsAt: string): Promise<ExplanationBooking> {
  const { data, error } = await db().rpc('move_explanation', {
    p_booking_id: bookingId,
    p_starts_at: startsAt,
  })
  throwQuery(error)
  if (!data) throw new Error('Impossibile spostare la call')
  return {
    id: data.id,
    company_id: data.company_id,
    user_id: data.user_id,
    starts_at: data.starts_at,
    ends_at: data.ends_at,
    whatsapp_phone: data.whatsapp_phone,
    created_at: data.created_at,
  }
}

export async function cancelExplanation(id: string, actor: Actor): Promise<void> {
  void actor
  const { error } = await db().from('explanation_bookings').delete().eq('id', id)
  throwQuery(error)
}

export async function addExplanationExtraSlot(
  input: AddExplanationExtraSlotInput,
  actor: Actor,
): Promise<ExplanationExtraSlot> {
  // Se l’orario era stato annullato, riaprilo prima di aggiungere l’extra.
  const { error: unblockError } = await db()
    .from('explanation_blocked_slots')
    .delete()
    .eq('day', input.dateKey)
    .eq('start_min', input.startMin)
  throwQuery(unblockError)

  const { data, error } = await db()
    .from('explanation_extra_slots')
    .insert({ day: input.dateKey, start_min: input.startMin, created_by: actor.id })
    .select('id, day, start_min, created_at')
    .single()
  throwQuery(error)
  return {
    id: data.id,
    date_key: data.day,
    start_min: data.start_min,
    created_at: data.created_at,
  }
}

export async function removeExplanationExtraSlot(id: string, actor: Actor): Promise<void> {
  void actor
  const { error } = await db().from('explanation_extra_slots').delete().eq('id', id)
  throwQuery(error)
}

export async function getExplanationBlockedSlots(): Promise<ExplanationBlockedSlot[]> {
  const { data, error } = await db()
    .from('explanation_blocked_slots')
    .select('id, day, start_min, created_at')
    .order('day', { ascending: true })
    .order('start_min', { ascending: true })
  throwQuery(error)
  return (data ?? []).map((row) => ({
    id: row.id,
    date_key: row.day,
    start_min: row.start_min,
    created_at: row.created_at,
  }))
}

export async function blockExplanationSlot(
  input: BlockExplanationSlotInput,
  actor: Actor,
): Promise<ExplanationBlockedSlot> {
  const { data, error } = await db()
    .from('explanation_blocked_slots')
    .insert({ day: input.dateKey, start_min: input.startMin, created_by: actor.id })
    .select('id, day, start_min, created_at')
    .single()
  throwQuery(error)
  return {
    id: data.id,
    date_key: data.day,
    start_min: data.start_min,
    created_at: data.created_at,
  }
}

export async function unblockExplanationSlot(id: string, actor: Actor): Promise<void> {
  void actor
  const { error } = await db().from('explanation_blocked_slots').delete().eq('id', id)
  throwQuery(error)
}

/** Annulla uno slot libero: rimuove un extra oppure blocca uno slot predefinito. */
export async function cancelEmptyExplanationSlot(
  input: { dateKey: string; startMin: number; extraId?: string },
  actor: Actor,
): Promise<void> {
  if (input.extraId) {
    await removeExplanationExtraSlot(input.extraId, actor)
    return
  }
  await blockExplanationSlot({ dateKey: input.dateKey, startMin: input.startMin }, actor)
}

function mapCollaboratorRow(profile: Record<string, unknown>): Collaborator | null {
  if (typeof profile.id !== 'string') return null
  const accepted = typeof profile.calls_accepted === 'number' ? profile.calls_accepted : 0
  const rejected = typeof profile.calls_rejected === 'number' ? profile.calls_rejected : 0
  const decided = accepted + rejected
  const role: UserRole = profile.role === 'admin' ? 'admin' : 'collaboratore'
  return {
    id: profile.id,
    full_name: typeof profile.full_name === 'string' ? profile.full_name : '',
    email: typeof profile.email === 'string' ? profile.email : '',
    role,
    active: profile.active !== false,
    approval_status: isApprovalStatus(profile.approval_status) ? profile.approval_status : 'approved',
    daily_goal: typeof profile.daily_goal === 'number' ? profile.daily_goal : 30,
    created_at: typeof profile.created_at === 'string' ? profile.created_at : '',
    assigned_companies: typeof profile.assigned_companies === 'number' ? profile.assigned_companies : 0,
    calls_total: typeof profile.calls_total === 'number' ? profile.calls_total : 0,
    calls_accepted: accepted,
    calls_rejected: rejected,
    acceptance_rate: decided === 0 ? null : Math.round((accepted / decided) * 100),
    settore_ids: [],
  }
}

export async function getCollaborators(): Promise<Collaborator[]> {
  const { data, error } = await db().rpc('collaborator_directory')
  if (allowEmptyOnBypass(error)) return []
  throwQuery(error)
  const rows = Array.isArray(data) ? data : []
  const people = rows
    .map((row) => (isRecord(row) ? mapCollaboratorRow(row) : null))
    .filter((person): person is Collaborator => person !== null)
  const { data: links, error: linkError } = await db()
    .from('collaboratore_settori')
    .select('user_id, settore_id')
  if (linkError) throwQuery(linkError)
  const byUser = new Map<string, string[]>()
  for (const link of links ?? []) {
    const list = byUser.get(link.user_id) ?? []
    list.push(link.settore_id)
    byUser.set(link.user_id, list)
  }
  return people.map((person) => ({ ...person, settore_ids: byUser.get(person.id) ?? [] }))
}

/** Nomi per menu e calendario: niente conteggi e niente email degli altri. */
export async function listPeople(): Promise<Collaborator[]> {
  const view = await db()
    .from('profile_names')
    .select('id, full_name, role, active')
    .order('full_name', { ascending: true })
  const fallback = view.error
    ? await db().from('profiles').select('id, full_name, role, active').order('full_name', { ascending: true })
    : null
  const data = view.error ? fallback?.data : view.data
  const error = view.error ? (fallback?.error ?? view.error) : null
  if (allowEmptyOnBypass(error)) return []
  throwQuery(error)
  return (data ?? []).map((profile) => ({
    id: profile.id,
    full_name: profile.full_name,
    email: '',
    role: profile.role === 'admin' ? 'admin' : 'collaboratore',
    active: profile.active,
    approval_status: 'approved' as const,
    daily_goal: 30,
    created_at: '',
    assigned_companies: 0,
    calls_total: 0,
    calls_accepted: 0,
    calls_rejected: 0,
    acceptance_rate: null,
    settore_ids: [],
  }))
}

export async function createCollaborator(input: CollaboratorDraft & { password?: string }): Promise<Collaborator> {
  const password = input.password
  if (!password) throw new Error('Inserisci una password')
  const email = input.email.trim().toLowerCase()
  if (!email) throw new Error('Inserisci un’email valida')
  const payload: CreateCollaboratorInput = {
    full_name: input.full_name,
    email,
    password,
    role: input.role,
    settore_ids: input.role === 'admin' ? [] : input.settore_ids,
  }
  await invokeAdminUsers({ action: 'create', ...payload })
  const people = await getCollaborators()
  const created = people.find((person) => person.email.toLowerCase() === email)
  if (!created) throw new Error('Collaboratore creato ma non trovato in elenco')
  return created
}

export async function updateCollaborator(
  userId: string,
  input: CollaboratorDraft,
  actorId: string,
): Promise<Collaborator> {
  void actorId
  await invokeAdminUsers({
    action: 'update',
    user_id: userId,
    full_name: input.full_name,
    role: input.role,
    email: input.email.trim().toLowerCase(),
    settore_ids: input.role === 'admin' ? [] : input.settore_ids,
  })
  if (typeof input.daily_goal === 'number') {
    const { error } = await db()
      .from('profiles')
      .update({ daily_goal: input.daily_goal })
      .eq('id', userId)
    throwQuery(error)
  }
  const people = await getCollaborators()
  const updated = people.find((person) => person.id === userId)
  if (!updated) throw new Error('Collaboratore non trovato')
  return updated
}

export async function syncCollaboratorSettori(userId: string, settoreIds: string[]): Promise<void> {
  const { error: deleteError } = await db().from('collaboratore_settori').delete().eq('user_id', userId)
  throwQuery(deleteError)
  if (settoreIds.length === 0) return
  const { data: rows, error: readError } = await db()
    .from('settori')
    .select('id')
    .in('id', settoreIds)
    .eq('attivo', true)
  throwQuery(readError)
  if ((rows ?? []).length !== settoreIds.length) {
    throw new Error('Uno o più settori non sono validi')
  }
  const { error: insertError } = await db().from('collaboratore_settori').insert(
    settoreIds.map((settore_id) => ({ user_id: userId, settore_id })),
  )
  throwQuery(insertError)
}

export async function setCollaboratorSettori(collaborator: Collaborator, settoreIds: string[]): Promise<Collaborator> {
  if (collaborator.role === 'admin') return collaborator
  if (settoreIds.length === 0) {
    throw new Error('Il collaboratore deve avere almeno un settore, oppure disattiva l’account')
  }
  await syncCollaboratorSettori(collaborator.id, settoreIds)
  const people = await getCollaborators()
  const updated = people.find((person) => person.id === collaborator.id)
  if (!updated) throw new Error('Collaboratore non trovato')
  return updated
}

export async function decideSignup(userId: string, accept: boolean, settoreIds: string[] = []): Promise<void> {
  const { data: profile, error: readError } = await db()
    .from('profiles')
    .select('role')
    .eq('id', userId)
    .eq('approval_status', 'pending')
    .maybeSingle()
  throwQuery(readError)
  if (!profile) throw new Error('Richiesta non trovata o già gestita')
  if (accept && profile.role === 'collaboratore' && settoreIds.length === 0) {
    throw new Error('Seleziona almeno un settore per il collaboratore')
  }

  const { error } = await db()
    .from('profiles')
    .update(
      accept
        ? { active: true, approval_status: 'approved' }
        : { active: false, approval_status: 'rejected' },
    )
    .eq('id', userId)
    .eq('approval_status', 'pending')
  throwQuery(error)

  if (accept && profile.role === 'collaboratore') {
    await syncCollaboratorSettori(userId, settoreIds)
  }
}

export async function getNextCompany(skipIds: string[] = []): Promise<Company | null> {
  const { data, error } = await db().rpc('next_company_for_call', {
    p_settore_id: readActiveSettoreId(),
    p_skip: skipIds,
  })
  throwQuery(error)
  if (!data) return null
  const mapped = mapCompanyFromUnknown(data)
  return getCompany(mapped.id).catch(() => mapped)
}

async function applyNewLoginPassword(newPassword: string): Promise<void> {
  const client = db()
  const { error } = await client.auth.updateUser({ password: newPassword })
  throwQuery(error)
  const { error: saveError } = await client.rpc('save_my_login_password', { p_password: newPassword })
  throwQuery(saveError)
}

/** Sessione attiva: non serve la password attuale (es. l’hai dimenticata ma sei ancora dentro). */
export async function setNewLoginPassword(newPassword: string): Promise<void> {
  const { data: userData, error: userError } = await db().auth.getUser()
  throwQuery(userError)
  if (!userData.user) throw new Error('Sessione non valida')
  await applyNewLoginPassword(newPassword)
}

export async function changePassword(currentPassword: string, newPassword: string): Promise<void> {
  const client = db()
  const { data: userData, error: userError } = await client.auth.getUser()
  throwQuery(userError)
  const email = userData.user?.email
  if (!email) throw new Error('Sessione non valida')

  const { error: reauthError } = await client.auth.signInWithPassword({
    email,
    password: currentPassword,
  })
  if (reauthError) throw new Error(mapAuthError(reauthError.message) || 'Password attuale non corretta')

  await applyNewLoginPassword(newPassword)
}

export async function requestPasswordReset(email: string): Promise<void> {
  const trimmed = email.trim().toLowerCase()
  const redirectTo = `${window.location.origin}/login`
  const { error } = await db().auth.resetPasswordForEmail(trimmed, { redirectTo })
  throwQuery(error)
}

export async function fetchMyLoginPassword(): Promise<string | null> {
  const { data, error } = await db().rpc('my_login_password')
  throwQuery(error)
  return typeof data === 'string' && data.length > 0 ? data : null
}

export async function deleteCollaborator(userId: string): Promise<void> {
  await invokeAdminUsers({ action: 'delete', user_id: userId })
}

export async function setCollaboratorActive(userId: string, active: boolean, actorId: string): Promise<void> {
  void actorId
  await invokeAdminUsers({ action: 'set_active', user_id: userId, active })
}

export async function resetCollaboratorPassword(
  userId: string,
  password: string,
  actorId: string,
): Promise<void> {
  void actorId
  await invokeAdminUsers({ action: 'reset_password', user_id: userId, password })
}

function parseDashboardPayload(data: Record<string, unknown>): DashboardStats {
  const byStatusRaw = Array.isArray(data.byStatus) ? data.byStatus : []
  const rankingRaw = Array.isArray(data.ranking) ? data.ranking : []
  const overdueRaw = Array.isArray(data.callbacksOverdue) ? data.callbacksOverdue : []
  const todayRaw = Array.isArray(data.callbacksToday) ? data.callbacksToday : []
  const asRecord = (value: unknown): Record<string, unknown> | null => (isRecord(value) ? value : null)

  return {
    total: typeof data.total === 'number' ? data.total : 0,
    assigned: typeof data.assigned === 'number' ? data.assigned : 0,
    byStatus: byStatusRaw
      .map(asRecord)
      .filter((item): item is Record<string, unknown> => item !== null)
      .map((item) => ({
        status: (typeof item.status === 'string' ? item.status : 'da_chiamare') as CompanyStatus,
        count: typeof item.count === 'number' ? item.count : 0,
      })),
    callsToday: typeof data.callsToday === 'number' ? data.callsToday : 0,
    callsThisWeek: typeof data.callsThisWeek === 'number' ? data.callsThisWeek : 0,
    acceptedToday: typeof data.acceptedToday === 'number' ? data.acceptedToday : 0,
    rejectedToday: typeof data.rejectedToday === 'number' ? data.rejectedToday : 0,
    acceptanceRate30d:
      typeof data.acceptanceRate30d === 'number'
        ? data.acceptanceRate30d
        : data.acceptanceRate30d === null
          ? null
          : null,
    dailyGoal: typeof data.dailyGoal === 'number' ? data.dailyGoal : 30,
    claimedCount: typeof data.claimedCount === 'number' ? data.claimedCount : 0,
    claimLimit: typeof data.claimLimit === 'number' ? data.claimLimit : CLAIM_LIMIT,
    ranking: rankingRaw
      .map(asRecord)
      .filter((item): item is Record<string, unknown> => item !== null)
      .map((item) => ({
        user_id: typeof item.user_id === 'string' ? item.user_id : '',
        full_name: typeof item.full_name === 'string' ? item.full_name : '',
        accepted: typeof item.accepted === 'number' ? item.accepted : 0,
      })),
    callbacksOverdue: overdueRaw
      .map(asRecord)
      .filter((item): item is Record<string, unknown> => item !== null)
      .map((item) => ({
        id: typeof item.id === 'string' ? item.id : '',
        name: typeof item.name === 'string' ? item.name : '',
        callback_at: typeof item.callback_at === 'string' ? item.callback_at : '',
        phone: typeof item.phone === 'string' ? item.phone : undefined,
      })),
    callbacksToday: todayRaw
      .map(asRecord)
      .filter((item): item is Record<string, unknown> => item !== null)
      .map((item) => ({
        id: typeof item.id === 'string' ? item.id : '',
        name: typeof item.name === 'string' ? item.name : '',
        callback_at: typeof item.callback_at === 'string' ? item.callback_at : '',
        phone: typeof item.phone === 'string' ? item.phone : undefined,
      })),
    callbacksDueCount: typeof data.callbacksDueCount === 'number' ? data.callbacksDueCount : 0,
  }
}

function asCount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function parseTeamPerson(value: unknown): TeamPersonStats | null {
  if (!isRecord(value)) return null
  const role: UserRole = value.role === 'admin' ? 'admin' : 'collaboratore'
  const daysRaw = Array.isArray(value.days) ? value.days : []
  const days: TeamDayStat[] = daysRaw.filter(isRecord).map((day) => ({
    day: typeof day.day === 'string' ? day.day : '',
    calls: asCount(day.calls),
    accepted: asCount(day.accepted),
    paid: asCount(day.paid),
  }))
  return {
    userId: typeof value.userId === 'string' ? value.userId : '',
    fullName: typeof value.fullName === 'string' ? value.fullName : 'Senza nome',
    role,
    active: value.active !== false,
    dailyGoal: asCount(value.dailyGoal) || 30,
    callsTotal: asCount(value.callsTotal),
    callsToday: asCount(value.callsToday),
    callsWeek: asCount(value.callsWeek),
    calls30d: asCount(value.calls30d),
    accepted: asCount(value.accepted),
    paid: asCount(value.paid),
    rejected: asCount(value.rejected),
    noAnswer: asCount(value.noAnswer),
    callback: asCount(value.callback),
    wrongNumber: asCount(value.wrongNumber),
    assigned: asCount(value.assigned),
    days: days.filter((day) => day.day !== ''),
  }
}

export async function getTeamCallStats(): Promise<TeamCallStats> {
  const { data, error } = await db().rpc('team_call_stats', { p_settore_id: readActiveSettoreId() })
  throwQuery(error)
  if (!isRecord(data)) throw new Error('Statistiche non disponibili')
  const peopleRaw = Array.isArray(data.people) ? data.people : []
  return {
    fromDay: typeof data.fromDay === 'string' ? data.fromDay : '',
    toDay: typeof data.toDay === 'string' ? data.toDay : '',
    people: peopleRaw.map(parseTeamPerson).filter((person): person is TeamPersonStats => person !== null && person.userId !== ''),
  }
}

export async function getDashboardStats(_viewer: DashboardViewer): Promise<DashboardStats> {
  const { data, error } = await db().rpc('dashboard_stats', { p_settore_id: readActiveSettoreId() })
  throwQuery(error)
  if (!isRecord(data)) throw new Error('Statistiche non disponibili')
  return parseDashboardPayload(data)
}



const SEARCH_SELECT = `
  id, user_id, name, country, region, regions, provinces, keywords,
  max_requests, estimated_queries, estimated_cost_eur,
  actual_requests, results_count, added_count, auto_add_to_companies,
  import_batch_id, summary, status, error_message, created_at, completed_at
`

function mapBatchSummary(value: unknown): BatchSummary | null {
  if (!isRecord(value)) return null
  return {
    comuni_done: Number(value.comuni_done ?? 0),
    comuni_total: Number(value.comuni_total ?? 0),
    found: Number(value.found ?? 0),
    inserted: Number(value.inserted ?? 0),
    duplicates_safe: Number(value.duplicates_safe ?? 0),
    duplicates_doubtful: Number(value.duplicates_doubtful ?? 0),
    without_phone: Number(value.without_phone ?? 0),
    requests: Number(value.requests ?? 0),
    estimated_cost_eur: Number(value.estimated_cost_eur ?? 0),
  }
}

function isSearchStatus(value: unknown): value is SearchStatus {
  return (
    typeof value === 'string' &&
    [
      'draft',
      'queued',
      'running',
      'completed',
      'partial_error',
      'failed',
      'cancelled',
      'paused',
      'paused_limit',
    ].includes(value)
  )
}

function mapPlacesSearch(row: Record<string, unknown>): PlacesSearch {
  const regions = Array.isArray(row.regions)
    ? row.regions.map(String)
    : typeof row.region === 'string' && row.region
      ? [row.region]
      : []
  return {
    id: String(row.id),
    user_id: String(row.user_id),
    name: String(row.name ?? ''),
    country: String(row.country ?? 'IT'),
    region: typeof row.region === 'string' ? row.region : null,
    regions,
    provinces: Array.isArray(row.provinces) ? row.provinces.map(String) : [],
    keywords: Array.isArray(row.keywords) ? row.keywords.map(String) : [],
    max_requests: Number(row.max_requests ?? 100),
    estimated_queries: Number(row.estimated_queries ?? 0),
    estimated_cost_eur: Number(row.estimated_cost_eur ?? 0),
    actual_requests: Number(row.actual_requests ?? 0),
    results_count: Number(row.results_count ?? 0),
    added_count: Number(row.added_count ?? 0),
    auto_add_to_companies: Boolean(row.auto_add_to_companies),
    import_batch_id: typeof row.import_batch_id === 'string' ? row.import_batch_id : null,
    summary: mapBatchSummary(row.summary),
    status: isSearchStatus(row.status) ? row.status : 'draft',
    error_message: typeof row.error_message === 'string' ? row.error_message : null,
    created_at: String(row.created_at),
    completed_at: typeof row.completed_at === 'string' ? row.completed_at : null,
  }
}

function mapSearchJob(row: Record<string, unknown>): SearchJob {
  return {
    id: String(row.id),
    search_id: String(row.search_id),
    status: isSearchStatus(row.status) ? row.status : 'queued',
    total_queries: Number(row.total_queries ?? 0),
    completed_queries: Number(row.completed_queries ?? 0),
    cursor_offset: Number(row.cursor_offset ?? 0),
    batch_size: Number(row.batch_size ?? 10),
    request_count: Number(row.request_count ?? 0),
    saturated_cells: Number(row.saturated_cells ?? 0),
    pending_cells: Number(row.pending_cells ?? 0),
    comuni_total: Number(row.comuni_total ?? 0),
    comuni_done: Number(row.comuni_done ?? 0),
    pause_summary: typeof row.pause_summary === 'string' ? row.pause_summary : null,
    error_message: typeof row.error_message === 'string' ? row.error_message : null,
    last_error: typeof row.last_error === 'string' ? row.last_error : null,
    updated_at: String(row.updated_at),
  }
}

function mapSearchResult(row: Record<string, unknown>): SearchResultRow {
  return {
    id: String(row.id),
    search_id: String(row.search_id),
    google_place_id: typeof row.google_place_id === 'string' ? row.google_place_id : null,
    name: String(row.name ?? ''),
    phone: String(row.phone ?? ''),
    phone_normalized: String(row.phone_normalized ?? ''),
    website: String(row.website ?? ''),
    address: typeof row.address === 'string' ? row.address : null,
    city: String(row.city ?? ''),
    province: String(row.province ?? ''),
    region: String(row.region ?? ''),
    country: String(row.country ?? 'IT'),
    business_status: typeof row.business_status === 'string' ? row.business_status : null,
    is_duplicate_in_db: Boolean(row.is_duplicate_in_db),
    is_duplicate_in_search: Boolean(row.is_duplicate_in_search),
    possible_duplicate: Boolean(row.possible_duplicate),
    similar_company_id: typeof row.similar_company_id === 'string' ? row.similar_company_id : null,
    discarded: Boolean(row.discarded),
    added_company_id: typeof row.added_company_id === 'string' ? row.added_company_id : null,
    auto_added: Boolean(row.auto_added),
    fetched_at: String(row.fetched_at),
    created_at: String(row.created_at),
  }
}

export async function getPlacesSearches(): Promise<PlacesSearch[]> {
  const { data, error } = await db()
    .from('searches')
    .select(SEARCH_SELECT)
    .eq('settore_id', readActiveSettoreId())
    .order('created_at', { ascending: false })
  if (allowEmptyOnBypass(error)) return []
  throwQuery(error)
  return (data ?? []).map((row) => mapPlacesSearch(row as Record<string, unknown>))
}

export async function getPlacesSearch(id: string): Promise<PlacesSearch | null> {
  const { data, error } = await db()
    .from('searches')
    .select(SEARCH_SELECT)
    .eq('id', id)
    .eq('settore_id', readActiveSettoreId())
    .maybeSingle()
  throwQuery(error)
  return data ? mapPlacesSearch(data as Record<string, unknown>) : null
}

export async function deletePlacesSearch(id: string): Promise<void> {
  const { error } = await db().from('searches').delete().eq('id', id)
  throwQuery(error)
}

export async function getSearchJob(searchId: string): Promise<SearchJob | null> {
  const { data, error } = await db()
    .from('search_jobs')
    .select(
      'id, search_id, status, total_queries, completed_queries, cursor_offset, batch_size, request_count, saturated_cells, pending_cells, comuni_total, comuni_done, pause_summary, error_message, updated_at',
    )
    .eq('search_id', searchId)
    .eq('settore_id', readActiveSettoreId())
    .maybeSingle()
  throwQuery(error)
  return data ? mapSearchJob(data as Record<string, unknown>) : null
}

export async function getSearchCoverage(searchId: string): Promise<SearchCoverage | null> {
  const { data, error } = await db().rpc('get_search_coverage', { p_search_id: searchId })
  throwQuery(error)
  if (!isRecord(data) || data.error) return null
  const rawUncovered = Array.isArray(data.uncovered_comuni) ? data.uncovered_comuni : []
  const uncovered_comuni: SearchCoverage['uncovered_comuni'] = []
  for (const item of rawUncovered) {
    if (!isRecord(item)) continue
    uncovered_comuni.push({
      comune_id: String(item.comune_id ?? ''),
      name: String(item.name ?? ''),
      province: String(item.province ?? ''),
      population: typeof item.population === 'number' ? item.population : null,
      pending_cells: Number(item.pending_cells ?? 0),
    })
  }
  return {
    comuni_total: Number(data.comuni_total ?? 0),
    comuni_done: Number(data.comuni_done ?? 0),
    cells_total: Number(data.cells_total ?? 0),
    cells_done: Number(data.cells_done ?? 0),
    cells_pending: Number(data.cells_pending ?? 0),
    cells_saturo: Number(data.cells_saturo ?? 0),
    cells_dense: Number(data.cells_dense ?? 0),
    cells_manual_review: Number(data.cells_manual_review ?? 0),
    cells_error: Number(data.cells_error ?? 0),
    uncovered_comuni,
  }
}

const KEYWORD_FALLBACK = [
  'impresa edile',
  'ditta edile',
  'impresa di costruzioni',
  'impresa di ristrutturazioni',
  'lavori edili',
]

export async function getRegionSearchReport(searchId: string): Promise<RegionSearchReport | null> {
  const { data, error } = await db().rpc('get_region_search_report', { p_search_id: searchId })
  throwQuery(error)
  if (!isRecord(data) || data.error) return null
  const regions = Array.isArray(data.regions) ? data.regions.map(String) : []
  const erroriRaw = Array.isArray(data.errori_celle) ? data.errori_celle : []
  const denseRaw = Array.isArray(data.celle_dense_dettaglio) ? data.celle_dense_dettaglio : []
  const errori_celle: RegionSearchReport['errori_celle'] = []
  for (const item of erroriRaw) {
    if (!isRecord(item)) continue
    errori_celle.push({
      comune: typeof item.comune === 'string' ? item.comune : null,
      province: typeof item.province === 'string' ? item.province : null,
      error: typeof item.error === 'string' ? item.error : null,
    })
  }
  const celle_dense_dettaglio: RegionSearchReport['celle_dense_dettaglio'] = []
  for (const item of denseRaw) {
    if (!isRecord(item)) continue
    celle_dense_dettaglio.push({
      comune: typeof item.comune === 'string' ? item.comune : null,
      province: typeof item.province === 'string' ? item.province : null,
      n_risultati: Number(item.n_risultati ?? 0),
      note: typeof item.note === 'string' ? item.note : null,
    })
  }
  return {
    search_id: String(data.search_id ?? searchId),
    regions,
    status: String(data.status ?? ''),
    comuni_completati: Number(data.comuni_completati ?? 0),
    comuni_totali: Number(data.comuni_totali ?? 0),
    celle_dense: Number(data.celle_dense ?? 0),
    aziende_nuove: Number(data.aziende_nuove ?? 0),
    doppioni_scartati: Number(data.doppioni_scartati ?? 0),
    richieste_google: Number(data.richieste_google ?? 0),
    costo_stimato_eur: Number(data.costo_stimato_eur ?? 0),
    errori_celle,
    celle_dense_dettaglio,
  }
}

export async function getPlacesSearchKeywords(): Promise<string[]> {
  const { data, error } = await db().rpc('get_places_search_keywords', {
    p_settore_id: readActiveSettoreId(),
  })
  if (error) {
    if (allowEmptyOnBypass(error)) return [...KEYWORD_FALLBACK]
    throwQuery(error)
  }
  if (Array.isArray(data)) {
    return data.map((k) => String(k).trim()).filter(Boolean)
  }
  return [...KEYWORD_FALLBACK]
}

export async function setPlacesSearchKeywords(keywords: string[]): Promise<string[]> {
  const { data, error } = await db().rpc('set_places_search_keywords', {
    p_settore_id: readActiveSettoreId(),
    p_keywords: keywords,
  })
  throwQuery(error)
  if (Array.isArray(data)) {
    return data.map((k) => String(k).trim()).filter(Boolean)
  }
  return keywords
}

export const SEARCH_RESULTS_PAGE = 50

export async function getSearchResults(
  searchId: string,
  offset = 0,
  limit = SEARCH_RESULTS_PAGE,
): Promise<{ rows: SearchResultRow[]; total: number }> {
  const { data, error, count } = await db()
    .from('search_results')
    .select('*', { count: 'exact' })
    .eq('search_id', searchId)
    .eq('settore_id', readActiveSettoreId())
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1)
  throwQuery(error)
  const rows = (data ?? []).map((row) => mapSearchResult(row as Record<string, unknown>))
  return { rows, total: count ?? rows.length }
}

export async function discardSearchResults(ids: string[], discarded = true): Promise<void> {
  if (ids.length === 0) return
  const { error } = await db().from('search_results').update({ discarded }).in('id', ids)
  throwQuery(error)
}

export async function addSearchResultsToCompanies(ids: string[]): Promise<AddSearchResultsResult> {
  const { data, error } = await db().rpc('add_search_results_to_companies', { p_ids: ids })
  throwQuery(error)
  if (!isRecord(data)) {
    return { inserted: 0, duplicates: 0, doubtful: 0, skipped: 0, without_phone: 0 }
  }
  return {
    inserted: Number(data.inserted ?? 0),
    duplicates: Number(data.duplicates ?? 0),
    doubtful: Number(data.doubtful ?? 0),
    skipped: Number(data.skipped ?? 0),
    without_phone: Number(data.without_phone ?? 0),
  }
}

export async function listComuniForSearch(params: {
  regions: string[]
  provinces?: string[]
  search?: string
}): Promise<SearchComuneOption[]> {
  if (params.regions.length === 0) return []
  const regions = [...new Set(params.regions.map(resolveItalyRegion))]
  const q = params.search?.trim()
  const pageSize = q ? 80 : 1000
  const collected: SearchComuneOption[] = []
  for (let from = 0; from < 20000; from += pageSize) {
    let query = db()
      .from('comuni')
      .select('id, name, province, region')
      .eq('country', 'IT')
      .in('region', regions)
      .not('bbox_sw_lat', 'is', null)
      .order('name', { ascending: true })
      .range(from, from + pageSize - 1)
    if (params.provinces && params.provinces.length > 0) {
      query = query.in('province', params.provinces)
    }
    if (q) query = query.ilike('name', `%${q}%`)
    const { data, error } = await query
    throwQuery(error)
    for (const row of data ?? []) {
      collected.push({
        id: String(row.id),
        name: String(row.name ?? ''),
        province: String(row.province ?? ''),
        region: String(row.region ?? ''),
      })
    }
    if ((data ?? []).length < pageSize || q) break
  }
  return collected
}

export async function listSearchProvinces(settoreId: string): Promise<SearchProvinceOption[]> {
  const { data, error } = await db().rpc('list_search_provinces', { p_settore_id: settoreId })
  throwQuery(error)
  const rows = Array.isArray(data) ? data : []
  const options: SearchProvinceOption[] = []
  for (const row of rows) {
    if (!isRecord(row)) continue
    const code = String(row.code ?? '').trim().toUpperCase()
    if (!code) continue
    options.push({
      code,
      name: provinceName(code),
      region: String(row.region ?? ''),
      comuni: Number(row.comuni ?? 0),
      comuni_fatti: Number(row.comuni_fatti ?? 0),
      covered: row.covered === true,
    })
  }
  return options
}

export async function estimatePlacesSearch(params: {
  regions: string[]
  keywords: string[]
  provinces?: string[]
  comune_ids?: string[]
}): Promise<PlacesEstimate> {
  const empty: PlacesEstimate = {
    comuni: 0,
    keywords: 0,
    queries: 0,
    estimated_cost_eur: 0,
    cost_per_request_eur: 0.032,
    comuni_preview: [],
  }

  const keywords = params.keywords.length
  const regions = [...new Set(params.regions.map(resolveItalyRegion))]
  if (regions.length === 0 || keywords === 0) return empty

  // Se sono selezionati paesi specifici, conta solo quelli
  if (params.comune_ids && params.comune_ids.length > 0) {
    const { data: rows, error } = await db()
      .from('comuni')
      .select('name, province, population')
      .eq('country', 'IT')
      .in('id', params.comune_ids)
      .not('bbox_sw_lat', 'is', null)
      .order('name', { ascending: true })
    throwQuery(error)
    const list = (rows ?? []) as Array<{ name: string; province: string; population: number | null }>
    const comuni = list.length
    const queries = comuni * keywords
    const cost = 0.032
    return {
      comuni,
      keywords,
      queries,
      estimated_cost_eur: Math.round(queries * cost * 10000) / 10000,
      cost_per_request_eur: cost,
      comuni_preview: list.slice(0, 80).map((r) => ({
        name: r.name,
        province: r.province,
        population: r.population,
      })),
    }
  }

  // Preferisci RPC (con preview). Se fallisce, conta da comuni.
  const { data, error } = await db().rpc('estimate_places_search_regions', {
    p_regions: regions,
    p_keywords: params.keywords,
    p_provinces: params.provinces?.length ? params.provinces : null,
    p_settore_id: readActiveSettoreId(),
  })

  if (!error && isRecord(data) && Number(data.comuni ?? 0) > 0) {
    const rawPreview = Array.isArray(data.comuni_preview) ? data.comuni_preview : []
    const comuni_preview: PlacesEstimate['comuni_preview'] = []
    for (const item of rawPreview) {
      if (!isRecord(item)) continue
      comuni_preview.push({
        name: String(item.name ?? ''),
        province: String(item.province ?? ''),
        population: typeof item.population === 'number' ? item.population : null,
      })
    }
    return {
      comuni: Number(data.comuni ?? 0),
      keywords: Number(data.keywords ?? keywords),
      queries: Number(data.queries ?? 0),
      estimated_cost_eur: Number(data.estimated_cost_eur ?? 0),
      cost_per_request_eur: Number(data.cost_per_request_eur ?? 0.032),
      comuni_preview,
    }
  }

  let countQuery = db()
    .from('comuni')
    .select('id', { count: 'exact', head: true })
    .eq('country', 'IT')
    .not('bbox_sw_lat', 'is', null)
    .in('region', regions)
  if (params.provinces && params.provinces.length > 0) {
    countQuery = countQuery.in('province', params.provinces)
  }
  const { count, error: countErr } = await countQuery
  throwQuery(countErr)

  let previewQuery = db()
    .from('comuni')
    .select('name, province, population')
    .eq('country', 'IT')
    .not('bbox_sw_lat', 'is', null)
    .in('region', regions)
    .order('population', { ascending: true, nullsFirst: false })
    .limit(80)
  if (params.provinces && params.provinces.length > 0) {
    previewQuery = previewQuery.in('province', params.provinces)
  }
  const { data: rows, error: previewErr } = await previewQuery
  throwQuery(previewErr)

  const list = (rows ?? []) as Array<{ name: string; province: string; population: number | null }>
  const comuni = count ?? 0
  const queries = comuni * keywords
  const cost = 0.032
  return {
    comuni,
    keywords,
    queries,
    estimated_cost_eur: Math.round(queries * cost * 10000) / 10000,
    cost_per_request_eur: cost,
    comuni_preview: list.map((r) => ({
      name: r.name,
      province: r.province,
      population: r.population,
    })),
  }
}

export async function cancelImportBatch(batchId: string): Promise<CancelBatchResult> {
  const { data, error } = await db().rpc('cancel_import_batch', { p_batch_id: batchId })
  throwQuery(error)
  if (!isRecord(data)) return { deleted: 0, kept: 0, kept_assigned: 0, kept_called: 0 }
  return {
    deleted: Number(data.deleted ?? 0),
    kept: Number(data.kept ?? 0),
    kept_assigned: Number(data.kept_assigned ?? 0),
    kept_called: Number(data.kept_called ?? 0),
  }
}

export async function getComuniCountByRegion(): Promise<{
  total: number
  by_region: Array<{ region: string; comuni: number }>
}> {
  const { data, error } = await db().rpc('comuni_count_by_region')
  throwQuery(error)
  if (!isRecord(data)) return { total: 0, by_region: [] }
  const raw = Array.isArray(data.by_region) ? data.by_region : []
  const by_region: Array<{ region: string; comuni: number }> = []
  for (const item of raw) {
    if (!isRecord(item)) continue
    by_region.push({
      region: String(item.region ?? ''),
      comuni: Number(item.comuni ?? 0),
    })
  }
  return { total: Number(data.total ?? 0), by_region }
}

export type BookableCompany = {
  id: string
  name: string
  city: string
  phone: string
  phone_e164: string | null
}

const BOOKABLE_SELECT = 'id, name, city, phone, phone_e164'

function mapBookable(row: {
  id: string
  name: string
  city: string
  phone: string
  phone_e164: string | null
}): BookableCompany {
  return {
    id: row.id,
    name: row.name,
    city: row.city,
    phone: row.phone,
    phone_e164: row.phone_e164,
  }
}

/** Aziende accettate per il menu di prenotazione. Il collaboratore vede solo le sue. */
export async function searchBookableCompanies(actor: Actor, search: string): Promise<BookableCompany[]> {
  let query = db()
    .from('companies')
    .select(BOOKABLE_SELECT)
    .eq('status', 'accettato')
    .eq('settore_id', readActiveSettoreId())
    .order('name', { ascending: true })
    .limit(40)
  if (actor.role !== 'admin') query = query.eq('assigned_to', actor.id)
  const term = search.trim()
  if (term) query = query.ilike('name', `%${term}%`)
  const { data, error } = await query
  throwQuery(error)
  return (data ?? []).map(mapBookable)
}

/** Solo le aziende delle prenotazioni visibili, senza note. */
export async function getCompaniesByIds(ids: string[]): Promise<BookableCompany[]> {
  const unique = [...new Set(ids.filter(Boolean))]
  if (unique.length === 0) return []
  const collected: BookableCompany[] = []
  for (let index = 0; index < unique.length; index += 100) {
    const chunk = unique.slice(index, index + 100)
    const { data, error } = await db().from('companies').select(BOOKABLE_SELECT).in('id', chunk)
    throwQuery(error)
    collected.push(...(data ?? []).map(mapBookable))
  }
  return collected
}

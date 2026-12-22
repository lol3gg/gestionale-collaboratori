import type { CallLog, Company } from '../types'

export type CallTab =
  | 'da_chiamare'
  | 'da_richiamare'
  | 'accettato'
  | 'pagato'
  | 'rifiutato'
  | 'numero_errato'
  | 'mie'

export const CALL_TABS: { id: CallTab; label: string }[] = [
  { id: 'da_chiamare', label: 'Da chiamare' },
  { id: 'da_richiamare', label: 'Da richiamare' },
  { id: 'accettato', label: 'Accettato' },
  { id: 'pagato', label: 'Pagato' },
  { id: 'rifiutato', label: 'Rifiutato' },
  { id: 'numero_errato', label: 'Numero errato' },
  { id: 'mie', label: 'Le mie' },
]

/** Esiti chiusi: una scheda ciascuno, senza il contenitore unico «Chiusi». */
export const CLOSED_CALL_TABS: CallTab[] = ['accettato', 'pagato', 'rifiutato', 'numero_errato']

export function visibleTabCounts(
  visible: CallTab[],
  current: CallTab,
  fetched: Partial<Record<CallTab, number>>,
  currentTotal: number,
): Record<CallTab, number> {
  const counts = emptyCallTabCounts()
  for (const id of visible) {
    counts[id] = id === current ? currentTotal : (fetched[id] ?? 0)
  }
  return counts
}

export function emptyCallTabCounts(): Record<CallTab, number> {
  return {
    da_chiamare: 0,
    da_richiamare: 0,
    accettato: 0,
    pagato: 0,
    rifiutato: 0,
    numero_errato: 0,
    mie: 0,
  }
}

/** Schede coda collaboratore: senza “Le mie” (già è la pagina). */
export const COLLABORATOR_CALL_TABS = CALL_TABS.filter((tab) => tab.id !== 'mie')

const ACCEPT_RETURN_KEY = 'devology_accept_return_tab'

export function isCallTab(value: string | null): value is CallTab {
  return CALL_TABS.some((tab) => tab.id === value)
}

/** Dopo «Accettato», il ritorno dal calendario riapre quella scheda. L’azienda non si cancella. */
export function rememberAcceptedReturn(): void {
  try {
    sessionStorage.setItem(ACCEPT_RETURN_KEY, 'accettato')
  } catch {
    // sessionStorage non disponibile
  }
}

export function peekAcceptedReturn(): boolean {
  try {
    return sessionStorage.getItem(ACCEPT_RETURN_KEY) === 'accettato'
  } catch {
    return false
  }
}

export function clearAcceptedReturn(): void {
  try {
    sessionStorage.removeItem(ACCEPT_RETURN_KEY)
  } catch {
    // sessionStorage non disponibile
  }
}

export function latestUndoableLog(companyId: string, logs: CallLog[], userId: string, isAdmin: boolean): CallLog | null {
  const history = logs
    .filter((log) => log.company_id === companyId)
    .sort((left, right) => right.created_at.localeCompare(left.created_at) || right.id.localeCompare(left.id))
  const latest = history[0]
  if (!latest) return null
  if (!isAdmin && latest.user_id !== userId) return null
  return latest
}

export function companyCallHistory(companyId: string, logs: CallLog[]): CallLog[] {
  return logs
    .filter((log) => log.company_id === companyId)
    .sort((left, right) => right.created_at.localeCompare(left.created_at) || right.id.localeCompare(left.id))
}

/** Scheda primaria: mutua esclusione (Le mie non duplica le schede per stato). */
export function primaryCallTab(company: Company, userId: string): CallTab {
  if (
    company.status === 'accettato' ||
    company.status === 'rifiutato' ||
    company.status === 'numero_errato'
  ) {
    return company.status
  }
  if (company.status === 'da_richiamare' || company.status === 'non_risponde') return 'da_richiamare'
  if (company.assignee_id === userId) return 'mie'
  return 'da_chiamare'
}

export function matchesCallTab(company: Company, tab: CallTab, userId: string): boolean {
  return primaryCallTab(company, userId) === tab
}

export function attemptsToday(companyId: string, logs: CallLog[]): number {
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  const from = start.getTime()
  return logs.filter(
    (log) =>
      log.company_id === companyId &&
      log.outcome === 'non_risponde' &&
      new Date(log.created_at).getTime() >= from,
  ).length
}

function lastWorkedAt(company: Company, logs: CallLog[]): string {
  const times = logs.filter((log) => log.company_id === company.id).map((log) => log.created_at)
  if (times.length === 0) return company.created_at
  return times.sort((left, right) => left.localeCompare(right)).at(-1) ?? company.created_at
}

export function sortCallQueue(companies: Company[], tab: CallTab, logs: CallLog[]): Company[] {
  const copy = [...companies]
  if (tab === 'da_richiamare') {
    copy.sort(
      (left, right) =>
        (left.callback_at ?? '').localeCompare(right.callback_at ?? '') ||
        left.name.localeCompare(right.name, 'it'),
    )
    return copy
  }
  copy.sort(
    (left, right) =>
      lastWorkedAt(left, logs).localeCompare(lastWorkedAt(right, logs)) ||
      left.name.localeCompare(right.name, 'it'),
  )
  return copy
}

export type CallListFilters = {
  query: string
  region: string
  province: string
  city: string
}

export function filterCallCompanies(companies: Company[], filters: CallListFilters): Company[] {
  const query = filters.query.trim().toLocaleLowerCase('it')
  return companies.filter((company) => {
    if (filters.region && company.region !== filters.region) return false
    if (filters.province && company.province !== filters.province) return false
    if (filters.city && company.city !== filters.city) return false
    if (query && !company.name.toLocaleLowerCase('it').includes(query)) return false
    return true
  })
}

export function uniqueSorted(values: string[]): string[] {
  return [...new Set(values.filter((value) => value.trim() !== ''))].sort((left, right) =>
    left.localeCompare(right, 'it'),
  )
}

export function callbackIso(value: string): string | null {
  if (!value) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return date.toISOString()
}

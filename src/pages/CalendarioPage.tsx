import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { CallBookingSheet } from '../components/calls/CallBookingSheet'
import { PageHeader } from '../components/layout/PageHeader'
import { Button } from '../components/ui/Button'
import { EmptyState } from '../components/ui/EmptyState'
import { Input, Select } from '../components/ui/Input'
import { Modal } from '../components/ui/Modal'
import { Spinner } from '../components/ui/Spinner'
import {
  useAddExplanationExtraSlot,
  useBookExplanation,
  useCancelEmptyExplanationSlot,
  useCancelExplanation,
  useExplanationBlockedSlots,
  useExplanationBookings,
  useExplanationExtraSlots,
  useOccupiedSlots,
  useMoveExplanation,
  useUnblockExplanationSlot,
} from '../hooks/useCalendar'
import { useBookableCompanies, useCompaniesByIds } from '../hooks/useCompanies'
import { usePeople } from '../hooks/useCollaborators'
import { useDebouncedValue } from '../hooks/useDebouncedValue'
import { useProfile } from '../hooks/useProfile'
import { useSector } from '../lib/sector'
import {
  addDays,
  blockedSlotsForDay,
  calendarConfigForSlug,
  calendarWeekdaysLabel,
  formatClock,
  isCalendarDayActive,
  isSameLocalDay,
  localDateKey,
  mondayOf,
  parseClockToMinutes,
  slotBounds,
  slotsForDay,
  startOfLocalDay,
  type CalendarConfig,
  type DaySlot,
} from '../lib/calendar'
import { forceUnlockBodyScroll } from '../lib/bodyScrollLock'
import { clearAcceptedReturn } from '../lib/calls'
import { normalizeWhatsapp, waMessageHref } from '../lib/phone'
import { errorMessage } from '../lib/validators'
import type { BookableCompany } from '../lib/api'
import type { ExplanationBooking } from '../types'

const dayTitle = new Intl.DateTimeFormat('it-IT', { weekday: 'short', day: 'numeric', month: 'short' })
const weekTitle = new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short' })
const weekTitleYear = new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short', year: 'numeric' })
const slotTitle = new Intl.DateTimeFormat('it-IT', { weekday: 'long', day: 'numeric', month: 'long' })

const callWhen = new Intl.DateTimeFormat('it-IT', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Europe/Rome',
})

function callLinkMessage(startsAt: string, companyName: string | undefined): string {
  const when = callWhen.format(new Date(startsAt))
  const who = companyName ? ` con ${companyName}` : ''
  return `Ciao, la call${who} è fissata per ${when}. Ti mando qui il link.`
}

function bookingOn(
  bookings: ExplanationBooking[],
  day: Date,
  slot: DaySlot,
  cfg: CalendarConfig,
): ExplanationBooking | null {
  const { starts } = slotBounds(day, slot, cfg)
  return bookings.find((booking) => new Date(booking.starts_at).getTime() === starts.getTime()) ?? null
}

function occupiedOn(
  slots: { starts_at: string; ends_at: string }[],
  day: Date,
  slot: DaySlot,
  cfg: CalendarConfig,
): boolean {
  const bounds = slotBounds(day, slot, cfg)
  const startMs = bounds.starts.getTime()
  const endMs = bounds.ends.getTime()
  return slots.some((item) => {
    const from = new Date(item.starts_at).getTime()
    const to = new Date(item.ends_at).getTime()
    return from < endMs && to > startMs
  })
}

export function CalendarioPage() {
  const { profile, loading } = useProfile()
  const { active, ready: sectorReady } = useSector()
  const calendarCfg = useMemo(() => calendarConfigForSlug(active?.slug), [active?.slug])
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const preferredCompanyId = searchParams.get('companyId') ?? ''
  const bookingsQuery = useExplanationBookings(profile)
  const [weekStart, setWeekStart] = useState(() => mondayOf(new Date()))
  const occupiedQuery = useOccupiedSlots(
    profile,
    weekStart.toISOString(),
    addDays(weekStart, 7).toISOString(),
  )
  const extrasQuery = useExplanationExtraSlots(profile)
  const blockedQuery = useExplanationBlockedSlots(profile)
  const peopleQuery = usePeople()
  const [companySearch, setCompanySearch] = useState('')
  const debouncedCompanySearch = useDebouncedValue(companySearch, 300)
  const bookingCompanyIds = useMemo(() => {
    const ids = (bookingsQuery.data ?? []).map((item) => item.company_id)
    if (preferredCompanyId) ids.push(preferredCompanyId)
    return [...new Set(ids.filter(Boolean))]
  }, [bookingsQuery.data, preferredCompanyId])
  const bookableQuery = useBookableCompanies(profile, debouncedCompanySearch)
  const namedQuery = useCompaniesByIds(profile, bookingCompanyIds)
  const book = useBookExplanation(profile)
  const moveCall = useMoveExplanation(profile)
  const cancel = useCancelExplanation(profile)
  const addExtra = useAddExplanationExtraSlot(profile)
  const cancelEmpty = useCancelEmptyExplanationSlot(profile)
  const unblock = useUnblockExplanationSlot(profile)
  const [draft, setDraft] = useState<{ startsAt: string; label: string } | null>(null)
  const [companyId, setCompanyId] = useState(preferredCompanyId)
  const [whatsapp, setWhatsapp] = useState('')
  const [whatsappError, setWhatsappError] = useState('')
  const [extraDraft, setExtraDraft] = useState<{ day: Date; time: string } | null>(null)
  const [openBookingId, setOpenBookingId] = useState<string | null>(null)
  const [movingId, setMovingId] = useState<string | null>(null)
  const [moveTarget, setMoveTarget] = useState<{ startsAt: string; label: string } | null>(null)

  const todayStart = startOfLocalDay(new Date())
  const currentWeekStart = mondayOf(todayStart)
  const todayMs = todayStart.getTime()
  const days = useMemo(
    () =>
      Array.from({ length: 7 }, (_, index) => addDays(weekStart, index)).filter(
        (day) => startOfLocalDay(day).getTime() >= todayMs && isCalendarDayActive(day, calendarCfg),
      ),
    [weekStart, todayMs, calendarCfg],
  )
  const canGoPrev = weekStart.getTime() > currentWeekStart.getTime()
  const bookable = useMemo(() => bookableQuery.data ?? [], [bookableQuery.data])
  const companyById = useMemo(() => {
    const map = new Map<string, BookableCompany>()
    for (const company of namedQuery.data ?? []) map.set(company.id, company)
    for (const company of bookable) map.set(company.id, company)
    return map
  }, [namedQuery.data, bookable])
  const menuCompanies = useMemo(() => {
    const options = [...bookable]
    const selected = companyId ? companyById.get(companyId) : undefined
    if (selected && !options.some((item) => item.id === selected.id)) options.unshift(selected)
    return options
  }, [bookable, companyById, companyId])
  const preferredCompany = preferredCompanyId ? (companyById.get(preferredCompanyId) ?? null) : null
  const people = peopleQuery.data ?? []
  const bookings = bookingsQuery.data ?? []
  const occupied = occupiedQuery.data ?? []
  const openBooking = bookings.find((item) => item.id === openBookingId) ?? null
  const movingBooking = bookings.find((item) => item.id === movingId) ?? null
  const extras = extrasQuery.data ?? []
  const blocked = blockedQuery.data ?? []
  const isAdmin = profile?.role === 'admin'
  const sampleDay = useMemo(() => {
    for (let index = 0; index < 7; index += 1) {
      const day = addDays(weekStart, index)
      if (isCalendarDayActive(day, calendarCfg)) return day
    }
    return weekStart
  }, [weekStart, calendarCfg])
  const defaultSlotsLabel = slotsForDay(sampleDay, [], [], calendarCfg)
    .map((slot) => `${formatClock(slot.startMin)}–${formatClock(slot.endMin)}`)
    .join(' e ')
  const weekdaysLabel = calendarWeekdaysLabel(calendarCfg)
  const minutes = calendarCfg.explanationMinutes

  useEffect(() => {
    if (!preferredCompanyId) return
    setCompanyId(preferredCompanyId)
  }, [preferredCompanyId])

  useEffect(() => {
    forceUnlockBodyScroll()
  }, [])

  function openDraft(day: Date, slot: DaySlot) {
    const bounds = slotBounds(day, slot, calendarCfg)
    const preferred = preferredCompanyId ? companyById.get(preferredCompanyId) : undefined
    const first = preferred ?? bookable[0]
    setCompanyId(first?.id ?? '')
    setWhatsapp(normalizeWhatsapp(first?.phone_e164 || first?.phone || '') ?? '')
    setWhatsappError('')
    setDraft({
      startsAt: bounds.starts.toISOString(),
      label: `${slotTitle.format(bounds.starts)}, ${formatClock(slot.startMin)}–${formatClock(slot.endMin)}`,
    })
  }

  function openExtraDraft(day: Date) {
    setExtraDraft({ day, time: formatClock(calendarCfg.dayStartMinutes) })
  }

  const calendarPending =
    loading ||
    !profile ||
    !sectorReady ||
    (bookingsQuery.isPending && !bookingsQuery.data) ||
    (extrasQuery.isPending && !extrasQuery.data) ||
    (blockedQuery.isPending && !blockedQuery.data)

  if (calendarPending) {
    return (
      <section>
        <PageHeader title="Calendario" />
        <div className="flex justify-center py-24">
          <Spinner className="h-8 w-8 text-primary-600" />
        </div>
      </section>
    )
  }

  if (bookingsQuery.isError || extrasQuery.isError || blockedQuery.isError) {
    return (
      <section>
        <PageHeader title="Calendario" />
        <EmptyState
          title="Impossibile caricare il calendario"
          description={errorMessage(
            bookingsQuery.error ?? extrasQuery.error ?? blockedQuery.error,
          )}
          action={
            <Button
              onClick={() => {
                void bookingsQuery.refetch()
                void extrasQuery.refetch()
                void blockedQuery.refetch()
              }}
            >
              Riprova
            </Button>
          }
        />
      </section>
    )
  }

  const rangeStart = days[0] ?? weekStart
  const rangeEnd = days[days.length - 1] ?? addDays(weekStart, 6)
  const range = `${weekTitle.format(rangeStart)} – ${weekTitleYear.format(rangeEnd)}`

  return (
    <section>
      <PageHeader
        title="Calendario"
        description={
          isAdmin
            ? `Disponibilità per le call di spiegazione. Ogni call dura ${minutes} minuti. Puoi aggiungere orari extra o annullare gli slot liberi così i collaboratori non li vedono.`
            : `Fissa una call di spiegazione con l’admin. Ogni call dura ${minutes} minuti.`
        }
      />

      {preferredCompany ? (
        <div className="mb-4 flex flex-col gap-3 rounded-xl border border-primary-200 bg-primary-50 px-4 py-3 text-[15px] text-primary-900 sm:flex-row sm:items-center sm:justify-between">
          <p>
            Scegli data e orario per <span className="font-semibold">{preferredCompany.name}</span>. Premi{' '}
            <span className="font-semibold">Prenota</span> e inserisci il cellulare WhatsApp: serve per mandare il
            link della call. Se torni indietro senza fissarla, l’azienda resta in Accettato.
          </p>
          <Button
            variant="secondary"
            className="shrink-0"
            onClick={() => navigate('/le-mie-aziende?tab=accettato')}
          >
            Torna indietro
          </Button>
        </div>
      ) : null}

      {movingBooking ? (
        <div className="mb-4 flex flex-col gap-3 rounded-xl border border-primary-200 bg-primary-50 px-4 py-3 text-[15px] text-primary-900 sm:flex-row sm:items-center sm:justify-between">
          <p>
            Scegli il nuovo giorno e orario. Lo slot di{' '}
            <span className="font-semibold">{callWhen.format(new Date(movingBooking.starts_at))}</span> torna libero.
          </p>
          <Button
            variant="secondary"
            className="shrink-0"
            onClick={() => {
              setMovingId(null)
              setMoveTarget(null)
            }}
          >
            Annulla spostamento
          </Button>
        </div>
      ) : null}

      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm font-medium text-ink">{range}</p>
        <div className="grid grid-cols-3 gap-2 sm:flex sm:flex-wrap">
          <Button
            variant="secondary"
            className="min-h-11 px-2 text-sm sm:px-4"
            disabled={!canGoPrev}
            onClick={() => setWeekStart((current) => addDays(current, -7))}
          >
            <span className="sm:hidden">←</span>
            <span className="hidden sm:inline">Settimana precedente</span>
          </Button>
          <Button
            variant="secondary"
            className="min-h-11 px-2 text-sm sm:px-4"
            onClick={() => setWeekStart(mondayOf(new Date()))}
          >
            Oggi
          </Button>
          <Button
            variant="secondary"
            className="min-h-11 px-2 text-sm sm:px-4"
            onClick={() => setWeekStart((current) => addDays(current, 7))}
          >
            <span className="sm:hidden">→</span>
            <span className="hidden sm:inline">Settimana successiva</span>
          </Button>
        </div>
      </div>

      <p className="mb-4 text-[15px] text-muted">
        Orari predefiniti {weekdaysLabel}: {defaultSlotsLabel}. Sabato e domenica non si fissano call.
        Un orario già preso non si può riusare.
        {isAdmin
          ? ` Come admin puoi aggiungere altri slot (da ${formatClock(calendarCfg.extraSlotEarliest)} a ${formatClock(calendarCfg.extraSlotLatest)}, durata ${minutes} minuti) oppure annullare quelli liberi.`
          : ''}
      </p>

      <div className="space-y-3">
        {days.length === 0 ? (
          <EmptyState
            title="Nessun giorno disponibile"
            description="Passa alla settimana successiva per vedere le disponibilità."
          />
        ) : null}
        {days.map((day) => {
          const daySlots = slotsForDay(day, extras, blocked, calendarCfg)
          const dayBlocked = isAdmin ? blockedSlotsForDay(day, blocked) : []
          const taken = daySlots.filter(
            (slot) =>
              bookingOn(bookings, day, slot, calendarCfg) ||
              occupiedOn(occupied, day, slot, calendarCfg),
          ).length
          const capacity = daySlots.length
          const full = capacity > 0 && taken >= capacity
          const today = isSameLocalDay(day, new Date())
          const dateKey = localDateKey(day)
          return (
            <article
              key={day.toISOString()}
              className={`card-surface p-4 ${today ? 'border-primary-300' : ''}`}
            >
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-[15px] font-semibold capitalize tracking-tight text-ink">{dayTitle.format(day)}</h2>
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`text-xs font-medium ${full || capacity === 0 ? 'text-muted' : 'text-primary-700'}`}>
                    {capacity === 0 ? 'Nessuno slot' : full ? 'Completo' : `${taken}/${capacity} posti`}
                  </span>
                  {isAdmin ? (
                    <Button variant="secondary" className="min-h-11 px-3 text-sm" onClick={() => openExtraDraft(day)}>
                      Aggiungi orario
                    </Button>
                  ) : null}
                </div>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {daySlots.map((slot) => {
                  const booking = bookingOn(bookings, day, slot, calendarCfg)
                  const blockedByOther = !booking && occupiedOn(occupied, day, slot, calendarCfg)
                  const bounds = slotBounds(day, slot, calendarCfg)
                  const past = bounds.starts.getTime() <= Date.now()
                  const clock = `${formatClock(slot.startMin)}–${formatClock(slot.endMin)}`
                  const mine = booking?.user_id === profile.id
                  const person = people.find((item) => item.id === booking?.user_id)
                  const company = booking ? companyById.get(booking.company_id) : undefined
                  const canSeeDetails = Boolean(booking)
                  const canCancel = Boolean(booking && (isAdmin || mine))
                  return (
                    <div
                      key={`${slot.startMin}-${slot.extraId ?? 'base'}`}
                      className="flex min-h-11 flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-canvas px-3 py-2.5"
                      style={
                        booking?.settore_colore
                          ? { borderLeftWidth: 4, borderLeftColor: booking.settore_colore }
                          : undefined
                      }
                    >
                      <div className="min-w-0">
                        <p className="text-[15px] font-semibold tabular-nums text-ink">
                          {clock}
                          {slot.isExtra ? (
                            <span className="ml-2 align-middle text-xs font-medium text-primary-700">Extra</span>
                          ) : null}
                        </p>
                        {booking ? (
                          <div className="min-w-0">
                            <p className="truncate text-[15px] text-muted">
                              {canSeeDetails
                                ? `${company?.name ?? 'Azienda'} · ${person?.full_name ?? 'Collaboratore'}`
                                : 'Occupato'}
                            </p>
                            {canSeeDetails && booking.whatsapp_phone ? (
                              <a
                                href={waMessageHref(
                                  booking.whatsapp_phone,
                                  callLinkMessage(booking.starts_at, company?.name),
                                )}
                                target="_blank"
                                rel="noreferrer"
                                className="text-sm font-semibold text-primary-700 hover:underline"
                              >
                                Manda il link · {booking.whatsapp_phone}
                              </a>
                            ) : null}
                          </div>
                        ) : blockedByOther ? (
                          <p className="truncate text-[15px] text-muted">Occupato</p>
                        ) : past ? (
                          <p className="text-xs text-muted">Passato</p>
                        ) : (
                          <p className="text-xs text-muted">Libero</p>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {booking && canSeeDetails ? (
                          <Button
                            variant="secondary"
                            className="min-h-11 px-3 text-sm"
                            onClick={() => setOpenBookingId(booking.id)}
                          >
                            Apri
                          </Button>
                        ) : null}
                        {booking && canCancel && !movingBooking ? (
                          <Button
                            variant="secondary"
                            className="min-h-11 px-3 text-sm"
                            disabled={cancel.isPending}
                            onClick={() => cancel.mutate(booking.id)}
                          >
                            Annulla
                          </Button>
                        ) : null}
                        {!booking && !past && movingBooking ? (
                          <Button
                            className="min-h-11 px-3 text-sm"
                            disabled={moveCall.isPending}
                            onClick={() =>
                              setMoveTarget({
                                startsAt: bounds.starts.toISOString(),
                                label: `${slotTitle.format(bounds.starts)}, ${clock}`,
                              })
                            }
                          >
                            Sposta qui
                          </Button>
                        ) : null}
                        {!booking && !past && !movingBooking ? (
                          <Button
                            className="min-h-11 px-3 text-sm"
                            disabled={full || book.isPending}
                            onClick={() => openDraft(day, slot)}
                          >
                            Prenota
                          </Button>
                        ) : null}
                        {isAdmin && !booking && !past ? (
                          <Button
                            variant="ghost"
                            className="min-h-11 px-3 text-sm"
                            disabled={cancelEmpty.isPending}
                            onClick={() =>
                              cancelEmpty.mutate({
                                dateKey,
                                startMin: slot.startMin,
                                extraId: slot.extraId,
                              })
                            }
                          >
                            Annulla slot
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  )
                })}
                {dayBlocked.map((item) => {
                  const clock = `${formatClock(item.start_min)}–${formatClock(item.start_min + minutes)}`
                  return (
                    <div
                      key={item.id}
                      className="flex min-h-11 flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-line bg-canvas/60 px-3 py-2.5 opacity-80"
                    >
                      <div className="min-w-0">
                        <p className="text-[15px] font-semibold tabular-nums text-muted">{clock}</p>
                        <p className="text-xs text-muted">Annullato · nascosto ai collaboratori</p>
                      </div>
                      <Button
                        variant="secondary"
                        className="min-h-11 px-3 text-sm"
                        disabled={unblock.isPending}
                        onClick={() => unblock.mutate(item.id)}
                      >
                        Riapri
                      </Button>
                    </div>
                  )
                })}
                {daySlots.length === 0 && dayBlocked.length === 0 ? (
                  <p className="text-sm text-muted sm:col-span-2">Nessuno slot per questo giorno.</p>
                ) : null}
              </div>
            </article>
          )
        })}
      </div>

      <Modal
        open={draft !== null}
        title="Prenota call di spiegazione"
        description={draft?.label}
        onClose={() => {
          setDraft(null)
          setWhatsappError('')
        }}
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                setDraft(null)
                setWhatsappError('')
              }}
            >
              Chiudi
            </Button>
            <Button
              loading={book.isPending}
              disabled={!companyId || !draft}
              onClick={() => {
                if (!draft || !companyId) return
                const normalized = normalizeWhatsapp(whatsapp)
                if (!normalized) {
                  setWhatsappError('Inserisci un cellulare WhatsApp. Un numero fisso non basta.')
                  return
                }
                book.mutate(
                  { companyId, startsAt: draft.startsAt, whatsapp: normalized },
                  {
                    onSuccess: () => {
                      clearAcceptedReturn()
                      setDraft(null)
                      setWhatsapp('')
                      setWhatsappError('')
                    },
                  },
                )
              }}
            >
              Conferma
            </Button>
          </>
        }
      >
        <div className="space-y-4">
            <Input
              label="Cerca azienda"
              value={companySearch}
              placeholder="Nome"
              onChange={(event) => setCompanySearch(event.target.value)}
            />
            {menuCompanies.length === 0 ? (
              <p className="text-sm text-muted">
                {bookableQuery.isFetching
                  ? 'Cerco le aziende accettate…'
                  : 'Non hai aziende da associare alla call.'}
              </p>
            ) : (
            <Select
              label="Azienda"
              value={companyId}
              onChange={(event) => {
                const nextId = event.target.value
                setCompanyId(nextId)
                if (!whatsapp.trim()) {
                  const next = companyById.get(nextId)
                  setWhatsapp(normalizeWhatsapp(next?.phone_e164 || next?.phone || '') ?? '')
                }
              }}
            >
              {menuCompanies.map((company) => (
                <option key={company.id} value={company.id}>
                  {company.name} · {company.city}
                </option>
              ))}
            </Select>
            )}
            <Input
              label="Cellulare WhatsApp"
              hint="Obbligatorio. È il numero a cui mandare il link della call."
              inputMode="tel"
              autoComplete="tel"
              placeholder="333 123 4567"
              value={whatsapp}
              error={whatsappError}
              onChange={(event) => {
                setWhatsapp(event.target.value)
                if (whatsappError) setWhatsappError('')
              }}
            />
          </div>
      </Modal>

      <Modal
        open={extraDraft !== null}
        title="Aggiungi orario"
        description={
          extraDraft
            ? `${slotTitle.format(extraDraft.day)} · durata ${minutes} minuti`
            : undefined
        }
        onClose={() => setExtraDraft(null)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setExtraDraft(null)}>
              Chiudi
            </Button>
            <Button
              loading={addExtra.isPending}
              disabled={!extraDraft?.time}
              onClick={() => {
                if (!extraDraft) return
                const startMin = parseClockToMinutes(extraDraft.time)
                if (startMin === null) return
                addExtra.mutate(
                  { dateKey: localDateKey(extraDraft.day), startMin },
                  { onSuccess: () => setExtraDraft(null) },
                )
              }}
            >
              Aggiungi
            </Button>
          </>
        }
      >
        <div className="space-y-2">
          <Input
            label="Ora di inizio"
            type="time"
            step={900}
            min={formatClock(calendarCfg.extraSlotEarliest)}
            max={formatClock(calendarCfg.extraSlotLatest - minutes)}
            value={extraDraft?.time ?? ''}
            onChange={(event) =>
              setExtraDraft((current) => (current ? { ...current, time: event.target.value } : current))
            }
          />
          <p className="text-sm text-muted">
            Tra {formatClock(calendarCfg.extraSlotEarliest)} e{' '}
            {formatClock(calendarCfg.extraSlotLatest - minutes)}, a
            scatti di 15 minuti.
          </p>
        </div>
      </Modal>

      {profile ? (
        <CallBookingSheet
          booking={openBooking}
          people={people}
          profile={profile}
          onClose={() => setOpenBookingId(null)}
          onMove={(booking) => {
            setOpenBookingId(null)
            setMovingId(booking.id)
          }}
        />
      ) : null}

      <Modal
        open={moveTarget !== null && movingBooking !== null}
        title="Spostare la call"
        description={moveTarget?.label}
        onClose={() => setMoveTarget(null)}
        footer={
          <>
            <Button variant="secondary" disabled={moveCall.isPending} onClick={() => setMoveTarget(null)}>
              Chiudi
            </Button>
            <Button
              loading={moveCall.isPending}
              onClick={() => {
                if (!movingBooking || !moveTarget) return
                moveCall.mutate(
                  { bookingId: movingBooking.id, startsAt: moveTarget.startsAt },
                  {
                    onSuccess: () => {
                      setMoveTarget(null)
                      setMovingId(null)
                    },
                  },
                )
              }}
            >
              Sposta
            </Button>
          </>
        }
      >
        <p className="text-sm text-muted">
          La call passa a questo orario. Quello di prima torna disponibile per un’altra prenotazione.
        </p>
      </Modal>
    </section>
  )
}

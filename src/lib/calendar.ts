import type { CalendarConfig } from './calendarConfig'

export { calendarConfigForSlug, calendarWeekdaysLabel, type CalendarConfig } from './calendarConfig'

/** @deprecated Usa `calendarConfigForSlug`. */
export const EXPLANATION_MINUTES = 45
/** @deprecated Usa `calendarConfigForSlug`. */
export const DAY_START_MINUTES = 17 * 60 + 30
/** @deprecated Usa `calendarConfigForSlug`. */
export const DAY_END_MINUTES = 19 * 60 + 30
/** @deprecated Usa `calendarConfigForSlug`. */
export const EXTRA_SLOT_EARLIEST = 8 * 60
/** @deprecated Usa `calendarConfigForSlug`. */
export const EXTRA_SLOT_LATEST = 21 * 60
export const ROME_TZ = 'Europe/Rome'

export type SlotMinutes = {
  startMin: number
  endMin: number
}

export type DaySlot = SlotMinutes & {
  isExtra: boolean
  extraId?: string
}

export type ExtraSlotLike = {
  id: string
  date_key: string
  start_min: number
}

export type BlockedSlotLike = {
  id: string
  date_key: string
  start_min: number
}

export function explanationSlots(cfg: CalendarConfig): SlotMinutes[] {
  const slots: SlotMinutes[] = []
  for (
    let start = cfg.dayStartMinutes;
    start + cfg.explanationMinutes <= cfg.dayEndMinutes;
    start += cfg.explanationMinutes
  ) {
    slots.push({ startMin: start, endMin: start + cfg.explanationMinutes })
  }
  return slots
}

export function formatClock(minutes: number): string {
  const hour = Math.floor(minutes / 60)
  const minute = minutes % 60
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
}

export function parseClockToMinutes(value: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim())
  if (!match) return null
  const hour = Number(match[1])
  const minute = Number(match[2])
  if (!Number.isInteger(hour) || !Number.isInteger(minute)) return null
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null
  return hour * 60 + minute
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

/** Parti data/ora in Europe/Rome per un istante UTC. */
export function romeParts(date: Date): {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
  weekday: number
} {
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: ROME_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    weekday: 'short',
    hourCycle: 'h23',
  })
  const parts = Object.fromEntries(fmt.formatToParts(date).map((p) => [p.type, p.value]))
  const weekdayMap: Record<string, number> = {
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
    Sun: 0,
  }
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    second: Number(parts.second),
    weekday: weekdayMap[parts.weekday ?? 'Mon'] ?? 1,
  }
}

/** Converte giorno calendario (YYYY-MM-DD) + minuti locali Rome → Date UTC. */
export function romeLocalToUtc(dateKey: string, startMin: number): Date {
  const hour = Math.floor(startMin / 60)
  const minute = startMin % 60
  let utc = Date.parse(`${dateKey}T${pad2(hour)}:${pad2(minute)}:00+01:00`)
  if (Number.isNaN(utc)) throw new Error('Data non valida')

  for (let i = 0; i < 4; i++) {
    const p = romeParts(new Date(utc))
    const gotKey = `${p.year}-${pad2(p.month)}-${pad2(p.day)}`
    const gotMin = p.hour * 60 + p.minute
    const wantMin = hour * 60 + minute
    const dayDelta =
      (Date.parse(`${dateKey}T12:00:00Z`) - Date.parse(`${gotKey}T12:00:00Z`)) / 86_400_000
    const deltaMs = (wantMin - gotMin) * 60_000 + dayDelta * 86_400_000
    if (deltaMs === 0 && p.second === 0) break
    utc += deltaMs - p.second * 1000
  }
  return new Date(utc)
}

export function startOfLocalDay(date: Date): Date {
  const p = romeParts(date)
  return romeLocalToUtc(`${p.year}-${pad2(p.month)}-${pad2(p.day)}`, 0)
}

export function localDateKey(date: Date): string {
  const p = romeParts(date)
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}`
}

export function addDays(date: Date, days: number): Date {
  const key = localDateKey(date)
  const base = Date.parse(`${key}T12:00:00Z`) + days * 86_400_000
  const p = romeParts(new Date(base))
  return romeLocalToUtc(`${p.year}-${pad2(p.month)}-${pad2(p.day)}`, 0)
}

export function mondayOf(date: Date): Date {
  const p = romeParts(date)
  const key = `${p.year}-${pad2(p.month)}-${pad2(p.day)}`
  const noon = Date.parse(`${key}T12:00:00Z`)
  const distance = p.weekday === 0 ? 6 : p.weekday - 1
  const mon = romeParts(new Date(noon - distance * 86_400_000))
  return romeLocalToUtc(`${mon.year}-${pad2(mon.month)}-${pad2(mon.day)}`, 0)
}

export function isSameLocalDay(left: Date, right: Date): boolean {
  return localDateKey(left) === localDateKey(right)
}

/** Sabato (6) o domenica (0) in Europe/Rome. */
export function isWeekendRome(date: Date): boolean {
  const weekday = romeParts(date).weekday
  return weekday === 0 || weekday === 6
}

export function isCalendarDayActive(day: Date, cfg: CalendarConfig): boolean {
  if (isWeekendRome(day)) return false
  const weekday = romeParts(day).weekday
  return cfg.weekdays.includes(weekday)
}

export function slotBounds(day: Date, slot: SlotMinutes, cfg: CalendarConfig): { starts: Date; ends: Date } {
  const key = localDateKey(day)
  const starts = romeLocalToUtc(key, slot.startMin)
  const ends = new Date(starts.getTime() + cfg.explanationMinutes * 60 * 1000)
  return { starts, ends }
}

export function rangesOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && aEnd > bStart
}

export function slotsForDay(
  day: Date,
  extras: ExtraSlotLike[],
  blocked: BlockedSlotLike[],
  cfg: CalendarConfig,
): DaySlot[] {
  if (!isCalendarDayActive(day, cfg)) return []
  const key = localDateKey(day)
  const blockedMins = new Set(
    blocked.filter((item) => item.date_key === key).map((item) => item.start_min),
  )
  const base: DaySlot[] = explanationSlots(cfg)
    .filter((slot) => !blockedMins.has(slot.startMin))
    .map((slot) => ({
      ...slot,
      isExtra: false,
    }))
  const custom: DaySlot[] = extras
    .filter((item) => item.date_key === key && !blockedMins.has(item.start_min))
    .map((item) => ({
      startMin: item.start_min,
      endMin: item.start_min + cfg.explanationMinutes,
      isExtra: true,
      extraId: item.id,
    }))

  const byStart = new Map<number, DaySlot>()
  for (const slot of base) byStart.set(slot.startMin, slot)
  for (const slot of custom) {
    if (!byStart.has(slot.startMin)) byStart.set(slot.startMin, slot)
  }
  return [...byStart.values()].sort((left, right) => left.startMin - right.startMin)
}

export function blockedSlotsForDay(day: Date, blocked: BlockedSlotLike[]): BlockedSlotLike[] {
  const key = localDateKey(day)
  return blocked
    .filter((item) => item.date_key === key)
    .sort((left, right) => left.start_min - right.start_min)
}

export function assertExtraSlot(day: Date, startMin: number, existing: DaySlot[], cfg: CalendarConfig): SlotMinutes {
  if (!isCalendarDayActive(day, cfg)) {
    throw new Error('In questo giorno non ci sono call disponibili')
  }
  if (!Number.isInteger(startMin) || startMin % 15 !== 0) {
    throw new Error('Scegli un orario a intervalli di 15 minuti')
  }
  if (startMin < cfg.extraSlotEarliest || startMin + cfg.explanationMinutes > cfg.extraSlotLatest) {
    throw new Error(
      `L’orario deve stare tra ${formatClock(cfg.extraSlotEarliest)} e ${formatClock(cfg.extraSlotLatest)}`,
    )
  }
  if (startOfLocalDay(day).getTime() < startOfLocalDay(new Date()).getTime()) {
    throw new Error('Non puoi aggiungere orari in un giorno passato')
  }
  const endMin = startMin + cfg.explanationMinutes
  const overlaps = existing.some((slot) => rangesOverlap(startMin, endMin, slot.startMin, slot.endMin))
  if (overlaps) throw new Error('Questo orario si sovrappone a uno già presente')
  return { startMin, endMin }
}

export function assertBookableSlot(
  startsAt: string,
  allowedStartMins: number[],
  cfg: CalendarConfig,
): { starts: Date; ends: Date } {
  const starts = new Date(startsAt)
  if (Number.isNaN(starts.getTime())) throw new Error('Orario non valido')
  if (!isCalendarDayActive(starts, cfg)) {
    throw new Error('In questo giorno non ci sono call disponibili')
  }
  const p = romeParts(starts)
  if (p.second !== 0) throw new Error('Orario non valido')
  const startMin = p.hour * 60 + p.minute
  if (!allowedStartMins.includes(startMin)) {
    throw new Error('Questo orario non rientra nella disponibilità')
  }
  const ends = new Date(starts.getTime() + cfg.explanationMinutes * 60 * 1000)
  if (starts.getTime() <= Date.now()) throw new Error('Non puoi prenotare un orario già passato')
  return { starts, ends }
}
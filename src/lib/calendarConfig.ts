export type CalendarConfig = {
  explanationMinutes: number
  dayStartMinutes: number
  dayEndMinutes: number
  /** ISO weekday: 1 = lunedì … 5 = venerdì, 0 = domenica */
  weekdays: readonly number[]
  extraSlotEarliest: number
  extraSlotLatest: number
}

const EDILIZIA: CalendarConfig = {
  explanationMinutes: 45,
  dayStartMinutes: 17 * 60 + 30,
  dayEndMinutes: 19 * 60 + 30,
  weekdays: [1, 2, 3, 4, 5],
  extraSlotEarliest: 8 * 60,
  extraSlotLatest: 21 * 60,
}

const CENTRI_ESTETICI: CalendarConfig = {
  explanationMinutes: 40,
  dayStartMinutes: 5 * 60 + 30,
  dayEndMinutes: 8 * 60 + 10,
  weekdays: [1, 3, 5],
  extraSlotEarliest: 5 * 60 + 30,
  extraSlotLatest: 8 * 60 + 10,
}

export function calendarConfigForSlug(slug: string | null | undefined): CalendarConfig {
  if (slug === 'centri-estetici') return CENTRI_ESTETICI
  return EDILIZIA
}

export function calendarWeekdaysLabel(cfg: CalendarConfig): string {
  if (cfg.weekdays.length === 5 && cfg.weekdays.every((d, i) => d === i + 1)) {
    return 'dal lunedì al venerdì'
  }
  const names = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato']
  return cfg.weekdays.map((d) => names[d === 0 ? 0 : d] ?? '').filter(Boolean).join(', ')
}
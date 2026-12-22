import { useMemo, useState } from 'react'
import { PageHeader } from '../components/layout/PageHeader'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { EmptyState } from '../components/ui/EmptyState'
import { Spinner } from '../components/ui/Spinner'
import { useTeamStats } from '../hooks/useTeamStats'
import { useProfile } from '../hooks/useProfile'
import { roleLabel } from '../lib/labels'
import { errorMessage } from '../lib/validators'
import type { TeamPersonStats } from '../types'

const dayFormat = new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short' })

const OUTCOMES: { key: keyof TeamPersonStats; label: string; color: string }[] = [
  { key: 'accepted', label: 'In call', color: 'var(--color-success-dot)' },
  { key: 'paid', label: 'Pagato', color: 'var(--color-primary-600)' },
  { key: 'rejected', label: 'Rifiutato', color: 'var(--color-danger-dot)' },
  { key: 'noAnswer', label: 'Non risponde', color: 'var(--color-warning-dot)' },
  { key: 'callback', label: 'Da richiamare', color: 'var(--color-violet-dot)' },
  { key: 'wrongNumber', label: 'Numero errato', color: 'var(--color-quiet-dot)' },
]

function asNumber(person: TeamPersonStats, key: keyof TeamPersonStats): number {
  const value = person[key]
  return typeof value === 'number' ? value : 0
}

function percent(part: number, total: number): string {
  if (total <= 0) return '—'
  return `${Math.round((part / total) * 100)}%`
}

function acceptanceRate(person: TeamPersonStats): string {
  return percent(person.accepted, person.accepted + person.rejected)
}

function closeRate(person: TeamPersonStats): string {
  return percent(person.paid, person.accepted)
}

function dayLabel(iso: string): string {
  const date = new Date(`${iso}T12:00:00`)
  if (Number.isNaN(date.getTime())) return iso
  return dayFormat.format(date)
}

function combinePeople(people: TeamPersonStats[]): TeamPersonStats | null {
  const first = people[0]
  if (!first) return null
  if (people.length === 1) return first
  return {
    userId: 'all',
    fullName: 'Tutti',
    role: 'admin',
    active: true,
    dailyGoal: people.reduce((sum, person) => sum + person.dailyGoal, 0),
    callsTotal: people.reduce((sum, person) => sum + person.callsTotal, 0),
    callsToday: people.reduce((sum, person) => sum + person.callsToday, 0),
    callsWeek: people.reduce((sum, person) => sum + person.callsWeek, 0),
    calls30d: people.reduce((sum, person) => sum + person.calls30d, 0),
    accepted: people.reduce((sum, person) => sum + person.accepted, 0),
    paid: people.reduce((sum, person) => sum + person.paid, 0),
    rejected: people.reduce((sum, person) => sum + person.rejected, 0),
    noAnswer: people.reduce((sum, person) => sum + person.noAnswer, 0),
    callback: people.reduce((sum, person) => sum + person.callback, 0),
    wrongNumber: people.reduce((sum, person) => sum + person.wrongNumber, 0),
    assigned: people.reduce((sum, person) => sum + person.assigned, 0),
    days: first.days.map((day) => ({
      day: day.day,
      calls: people.reduce((sum, person) => sum + (person.days.find((item) => item.day === day.day)?.calls ?? 0), 0),
      accepted: people.reduce(
        (sum, person) => sum + (person.days.find((item) => item.day === day.day)?.accepted ?? 0),
        0,
      ),
      paid: people.reduce(
        (sum, person) => sum + (person.days.find((item) => item.day === day.day)?.paid ?? 0),
        0,
      ),
    })),
  }
}

function StatCard({ label, value, hint, accent }: { label: string; value: string | number; hint?: string; accent?: string }) {
  return (
    <article className="stat-card bg-surface p-4" style={{ ['--stat-accent' as string]: accent ?? 'var(--color-primary-600)' }}>
      <p className="text-[13px] font-medium tracking-wide text-muted uppercase">{label}</p>
      <p className="mt-2 text-3xl font-semibold tracking-tight tabular-nums text-ink">{value}</p>
      {hint ? <p className="mt-1 text-xs text-muted">{hint}</p> : null}
    </article>
  )
}

function OutcomeChart({ person }: { person: TeamPersonStats }) {
  const max = Math.max(1, ...OUTCOMES.map((item) => asNumber(person, item.key)))
  return (
    <article className="card-surface min-w-0 p-4 sm:p-5">
      <h2 className="text-sm font-semibold text-ink">Esiti</h2>
      <p className="mt-1 text-xs text-muted">
        Le percentuali sono sul totale chiamate. Pagato è calcolato sulle call fissate.
      </p>
      <ul className="mt-4 space-y-3">
        {OUTCOMES.map((item) => {
          const count = asNumber(person, item.key)
          const width = Math.round((count / max) * 100)
          const share = item.key === 'paid' ? percent(count, person.accepted) : percent(count, person.callsTotal)
          return (
            <li key={item.key}>
              <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
                <span className="text-ink">{item.label}</span>
                <span className="tabular-nums text-muted">
                  {count} · {share}
                  {item.key === 'paid' ? ' delle call' : ''}
                </span>
              </div>
              <div className="h-2.5 overflow-hidden rounded-full bg-canvas">
                <div className="h-full rounded-full" style={{ width: `${width}%`, background: item.color }} />
              </div>
            </li>
          )
        })}
      </ul>
    </article>
  )
}

function DailyChart({ person }: { person: TeamPersonStats }) {
  const max = Math.max(1, ...person.days.map((day) => day.calls))
  return (
    <article className="card-surface min-w-0 p-4 sm:p-5">
      <h2 className="text-sm font-semibold text-ink">Ultimi 14 giorni</h2>
      <p className="mt-1 text-xs text-muted">Chiamate al giorno. La parte scura sono le call fissate.</p>
      {person.days.length === 0 ? (
        <p className="mt-6 text-sm text-muted">Nessun giorno da mostrare.</p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <div className="flex h-44 min-w-[36rem] items-end gap-1.5">
            {person.days.map((day) => {
              const height = day.calls === 0 ? 4 : Math.max(8, Math.round((day.calls / max) * 100))
              const acceptedHeight = day.calls === 0 ? 0 : Math.round((day.accepted / day.calls) * 100)
              return (
                <div key={day.day} className="flex min-w-0 flex-1 flex-col items-center gap-1">
                  <span className="text-[11px] tabular-nums text-muted">{day.calls}</span>
                  <div className="flex h-32 w-full items-end">
                    <div
                      className="relative w-full overflow-hidden rounded-t-md bg-primary-200"
                      style={{ height: `${height}%` }}
                      title={`${dayLabel(day.day)}: ${day.calls} chiamate, ${day.accepted} in call, ${day.paid} pagate`}
                    >
                      <div
                        className="absolute inset-x-0 bottom-0 bg-primary-600"
                        style={{ height: `${acceptedHeight}%` }}
                      />
                    </div>
                  </div>
                  <span className="truncate text-[10px] text-muted">{dayLabel(day.day)}</span>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </article>
  )
}

function PeopleComparison({ people }: { people: TeamPersonStats[] }) {
  const max = Math.max(1, ...people.map((person) => person.callsTotal))
  return (
    <article className="card-surface mt-4 overflow-hidden">
      <div className="border-b border-line px-4 py-4 sm:px-5">
        <h2 className="text-sm font-semibold text-ink">Confronto</h2>
        <p className="mt-1 text-xs text-muted">Chiamate, esiti e tasso di accettazione di ogni account.</p>
      </div>
      <ul className="divide-y divide-line">
        {people.map((person) => (
          <li key={person.userId} className="px-4 py-3.5 sm:px-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate font-medium text-ink">{person.fullName}</p>
                <p className="text-xs text-muted">{roleLabel(person.role)}</p>
              </div>
              <p className="text-sm font-semibold tabular-nums text-ink">{acceptanceRate(person)}</p>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-canvas">
              <div
                className="h-full rounded-full bg-primary-600"
                style={{ width: `${Math.round((person.callsTotal / max) * 100)}%` }}
              />
            </div>
            <p className="mt-2 text-xs tabular-nums text-muted">
              {person.callsTotal} chiamate · {person.accepted} in call · {person.paid} pagati ·{' '}
              {person.rejected} rifiutate · {person.assigned} in carico
            </p>
          </li>
        ))}
      </ul>
    </article>
  )
}

export function StatistichePage() {
  const { profile, loading } = useProfile()
  const query = useTeamStats(profile)
  const [selectedId, setSelectedId] = useState<string>('all')
  const isAdmin = profile?.role === 'admin'

  const people = useMemo(() => query.data?.people ?? [], [query.data])
  const view = useMemo(() => {
    if (!isAdmin || selectedId === 'all') return combinePeople(people)
    return people.find((person) => person.userId === selectedId) ?? combinePeople(people)
  }, [isAdmin, people, selectedId])

  const firstLoad = query.isPending && !query.data
  const refreshing = query.isFetching && Boolean(query.data)

  if (loading || !profile || firstLoad) {
    return (
      <section>
        <PageHeader title="Statistiche" />
        <div className="flex justify-center py-24">
          <Spinner className="h-8 w-8 text-primary-600" />
        </div>
      </section>
    )
  }

  if (query.isError) {
    return (
      <section>
        <PageHeader title="Statistiche" />
        <EmptyState
          title="Impossibile caricare le statistiche"
          description={errorMessage(query.error)}
          action={<Button onClick={() => void query.refetch()}>Riprova</Button>}
        />
      </section>
    )
  }

  if (!view) {
    return (
      <section>
        <PageHeader title="Statistiche" />
        <EmptyState title="Nessun account" description="Non ci sono persone da mostrare." />
      </section>
    )
  }

  const singlePerson = !isAdmin || selectedId !== 'all'

  return (
    <section className={`min-w-0 overflow-x-hidden ${refreshing ? 'opacity-60' : ''}`}>
      <PageHeader
        title="Statistiche"
        description={
          isAdmin
            ? 'Chiamate, call fissate e chiusure pagate di amministratori e collaboratori.'
            : 'Le tue chiamate, le call fissate e le chiusure pagate.'
        }
      />

      {isAdmin && people.length > 1 ? (
        <div className="mb-5 flex min-w-0 gap-2 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <button
            type="button"
            className={`min-h-11 shrink-0 rounded-full px-4 py-2 text-[15px] font-medium ${
              selectedId === 'all' ? 'btn-primary-solid shadow-sm' : 'bg-surface text-ink ring-1 ring-line'
            }`}
            onClick={() => setSelectedId('all')}
          >
            Tutti
          </button>
          {people.map((person) => {
            const selected = selectedId === person.userId
            return (
              <button
                key={person.userId}
                type="button"
                className={`inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full px-4 py-2 text-[15px] font-medium ${
                  selected ? 'btn-primary-solid shadow-sm' : 'bg-surface text-ink ring-1 ring-line'
                }`}
                onClick={() => setSelectedId(person.userId)}
              >
                {person.fullName}
                <Badge variant={person.role === 'admin' ? 'info' : 'neutral'} showDot={false}>
                  {person.role === 'admin' ? 'Admin' : 'Collaboratore'}
                </Badge>
              </button>
            )
          })}
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Chiamate" value={view.callsTotal} hint="Tutte" />
        <StatCard
          label="Oggi"
          value={view.callsToday}
          hint={singlePerson ? `Obiettivo ${view.dailyGoal}` : 'Somma degli account'}
        />
        <StatCard label="Settimana" value={view.callsWeek} hint="Da lunedì" />
        <StatCard
          label="Tasso accettazione"
          value={acceptanceRate(view)}
          hint="Call fissate su sì e no"
          accent="var(--color-success-dot)"
        />
        <StatCard label="In call" value={view.accepted} hint="Call fissate" accent="var(--color-success-dot)" />
        <StatCard label="Pagati" value={view.paid} hint="Hanno pagato" accent="var(--color-primary-600)" />
        <StatCard
          label="Chiusura"
          value={closeRate(view)}
          hint="Pagati su call fissate"
          accent="var(--color-primary-600)"
        />
        <StatCard label="Rifiutati" value={view.rejected} accent="var(--color-danger-dot)" />
        <StatCard label="Ultimi 30 giorni" value={view.calls30d} />
        <StatCard label="In carico" value={view.assigned} hint="Aziende assegnate ora" />
      </div>

      <div className="mt-4 grid min-w-0 gap-4 lg:grid-cols-2">
        <OutcomeChart person={view} />
        <DailyChart person={view} />
      </div>

      {isAdmin && selectedId === 'all' ? <PeopleComparison people={people} /> : null}
    </section>
  )
}

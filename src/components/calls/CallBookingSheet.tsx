import { useState } from 'react'
import { CompanyStatusBadge } from '../companies/CompanyStatusBadge'
import { Button } from '../ui/Button'
import { Drawer } from '../ui/Drawer'
import { Spinner } from '../ui/Spinner'
import { useAddCompanyNote, useCompany } from '../../hooks/useCompanies'
import { useCancelExplanation } from '../../hooks/useCalendar'
import { formatDateTime } from '../../lib/format'
import { displayAuthorName } from '../../lib/mapCompany'
import { statusLabel } from '../../lib/labels'
import { telHref, waMessageHref } from '../../lib/phone'
import { websiteHref, websiteLabel } from '../../lib/companies'
import type { Collaborator, ExplanationBooking, Profile } from '../../types'

const callWhen = new Intl.DateTimeFormat('it-IT', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Europe/Rome',
})

function callLinkMessage(startsAt: string, companyName: string): string {
  return `Ciao, la call con ${companyName} è fissata per ${callWhen.format(new Date(startsAt))}. Ti mando qui il link.`
}

type CallBookingSheetProps = {
  booking: ExplanationBooking | null
  people: Collaborator[]
  profile: Profile
  onClose: () => void
  onMove: (booking: ExplanationBooking) => void
}

export function CallBookingSheet({ booking, people, profile, onClose, onMove }: CallBookingSheetProps) {
  const companyQuery = useCompany(booking?.company_id ?? null, profile)
  const addNote = useAddCompanyNote(profile)
  const cancel = useCancelExplanation(profile)
  const [note, setNote] = useState('')
  const company = companyQuery.data ?? null
  const person = people.find((item) => item.id === booking?.user_id)
  const notes = company ? [...company.notes].sort((left, right) => left.created_at.localeCompare(right.created_at)) : []
  const phoneLink = company ? telHref(company.phone, company.phone_e164) : ''
  const site = company ? websiteHref(company.website) : ''

  const saveNote = () => {
    if (!company || !note.trim()) return
    addNote.mutate(
      { id: company.id, body: note.trim() },
      { onSuccess: () => setNote('') },
    )
  }

  return (
    <Drawer
      open={booking !== null}
      title={company?.name ?? 'Call'}
      description={booking ? callWhen.format(new Date(booking.starts_at)) : undefined}
      onClose={onClose}
      footer={
        booking ? (
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button className="min-h-11 flex-1" onClick={() => onMove(booking)}>
              Sposta giorno
            </Button>
            <Button
              variant="secondary"
              className="min-h-11 flex-1"
              loading={cancel.isPending}
              onClick={() => {
                cancel.mutate(booking.id, { onSuccess: onClose })
              }}
            >
              Annulla call
            </Button>
          </div>
        ) : null
      }
    >
      {!booking ? null : companyQuery.isPending ? (
        <div className="flex justify-center py-10">
          <Spinner className="h-6 w-6 text-primary-600" />
        </div>
      ) : !company ? (
        <p className="text-sm text-muted">Impossibile aprire i dati di questa azienda.</p>
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center gap-2">
            <CompanyStatusBadge status={company.status} />
            <span className="text-sm text-muted">{statusLabel(company.status)}</span>
          </div>
          <dl className="grid gap-3 sm:grid-cols-2">
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-muted">Fissata da</dt>
              <dd className="mt-1 text-sm text-ink">{person?.full_name || '—'}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-muted">Dove</dt>
              <dd className="mt-1 text-sm text-ink">
                {company.city} ({company.province}) · {company.region}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-muted">Telefono</dt>
              <dd className="mt-1 text-sm text-ink">{company.phone || '—'}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-muted">WhatsApp</dt>
              <dd className="mt-1 text-sm text-ink">{booking.whatsapp_phone || '—'}</dd>
            </div>
            {company.address ? (
              <div className="sm:col-span-2">
                <dt className="text-xs font-medium uppercase tracking-wide text-muted">Indirizzo</dt>
                <dd className="mt-1 text-sm text-ink">{company.address}</dd>
              </div>
            ) : null}
          </dl>
          <div className="flex flex-wrap gap-2">
            {phoneLink ? (
              <a href={phoneLink} className="btn-primary-solid inline-flex min-h-11 items-center rounded-xl px-4 text-sm font-semibold">
                Chiama
              </a>
            ) : null}
            {booking.whatsapp_phone ? (
              <a
                href={waMessageHref(booking.whatsapp_phone, callLinkMessage(booking.starts_at, company.name))}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-11 items-center rounded-xl border border-line bg-surface px-4 text-sm font-semibold text-ink"
              >
                Manda il link
              </a>
            ) : null}
            {site ? (
              <a href={site} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center text-sm font-semibold text-primary-700 hover:underline">
                {websiteLabel(company.website)}
              </a>
            ) : null}
          </div>

          <div>
            <h3 className="text-sm font-semibold text-ink">Note</h3>
            <p className="mt-1 text-sm text-muted">Le note restano sull’azienda. L’amministratore le vede tutte.</p>
            {notes.length === 0 ? (
              <p className="mt-3 text-sm text-muted">Nessuna nota.</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {notes.map((item) => (
                  <li key={item.id} className="rounded-xl bg-canvas px-3 py-2.5">
                    <p className="text-sm text-ink">{item.body}</p>
                    <p className="mt-1 text-xs text-muted">
                      {displayAuthorName(item.author_id, item.author_name, people)} · {formatDateTime(item.created_at)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
            <label className="mt-3 block text-sm font-medium text-ink" htmlFor={`nota-call-${company.id}`}>
              Nuova nota
            </label>
            <textarea
              id={`nota-call-${company.id}`}
              value={note}
              rows={3}
              maxLength={2000}
              placeholder="Cosa è emerso sulla call o sull’azienda"
              className="mt-1 w-full rounded-xl border border-line bg-surface px-3 py-2.5 text-base text-ink shadow-sm outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20"
              onChange={(event) => setNote(event.target.value)}
            />
            <Button className="mt-2 min-h-11" loading={addNote.isPending} disabled={!note.trim()} onClick={saveNote}>
              Salva nota
            </Button>
          </div>
        </div>
      )}
    </Drawer>
  )
}

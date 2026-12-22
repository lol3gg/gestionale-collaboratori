import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChevronDown } from 'lucide-react'
import { isCallbackOverdue } from '../../lib/callbacks'
import { attemptsToday, companyCallHistory, latestUndoableLog } from '../../lib/calls'
import { websiteHref, websiteLabel } from '../../lib/companies'
import { formatDateTime } from '../../lib/format'
import { displayAuthorName } from '../../lib/mapCompany'
import { statusLabel } from '../../lib/labels'
import { telHref } from '../../lib/phone'
import type { CallLog, Collaborator, Company, CompanyStatus, Profile } from '../../types'
import { CompanyStatusBadge } from '../companies/CompanyStatusBadge'
import { companyAssigneeLabel } from '../companies/CompanyTable'
import { Button } from '../ui/Button'
import { Drawer } from '../ui/Drawer'
import { Modal } from '../ui/Modal'
import { Select } from '../ui/Input'
import { CompanyContactActions } from './CompanyContactActions'
import { CLAIM_LIMIT } from '../../lib/api'
import { outcomeButtonClass, statusEdgeClass } from '../../lib/statusColors'

const OUTCOMES: { outcome: CompanyStatus; label: string }[] = [
  { outcome: 'non_risponde', label: 'Non risponde' },
  { outcome: 'accettato', label: 'Accettato' },
  { outcome: 'rifiutato', label: 'Rifiutato' },
  { outcome: 'numero_errato', label: 'Numero errato' },
]

type CallCardProps = {
  company: Company
  logs: CallLog[]
  people: Collaborator[]
  profile: Profile
  note: string
  busy: boolean
  mode?: 'admin' | 'collaborator'
  claimedCount?: number
  claimLimit?: number
  onNote: (value: string) => void
  onOutcome: (outcome: CompanyStatus) => void | Promise<unknown>
  onCallback: () => void
  onClaim?: () => void
  onAssign?: (assigneeId: string) => void
  onRelease?: () => void
  onUndo?: (logId: string) => void
  onDelete?: () => void | Promise<unknown>
}

export function CallCard({
  company,
  logs,
  people,
  profile,
  note,
  busy,
  mode = 'admin',
  claimedCount = 0,
  claimLimit = CLAIM_LIMIT,
  onNote,
  onOutcome,
  onCallback,
  onClaim,
  onAssign,
  onRelease,
  onUndo,
  onDelete,
}: CallCardProps) {
  const navigate = useNavigate()
  const [detailOpen, setDetailOpen] = useState(false)
  const [acceptOpen, setAcceptOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [payOpen, setPayOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const attempts = attemptsToday(company.id, logs)
  const site = websiteHref(company.website)
  const isAdmin = mode === 'admin'
  const phoneLink = telHref(company.phone, company.phone_e164)
  const history = companyCallHistory(company.id, logs)
  const undoable = latestUndoableLog(company.id, logs, profile.id, isAdmin)
  const activePeople = people.filter((person) => person.active && person.role === 'collaboratore')
  const current = people.find((person) => person.id === company.assignee_id) ?? null
  const options =
    current && !activePeople.some((person) => person.id === current.id) ? [...activePeople, current] : activePeople

  const handleOutcome = (outcome: CompanyStatus) => {
    if (outcome === 'accettato') {
      setAcceptOpen(true)
      return
    }
    void Promise.resolve(onOutcome(outcome)).catch(() => {
      // Il toast della mutation ha già mostrato l'errore.
    })
  }

  const confirmPaid = () => {
    void (async () => {
      try {
        await onOutcome('pagato')
        setPayOpen(false)
        setDetailOpen(false)
      } catch {
        // Resta sulla scheda: l'errore è già mostrato dal toast della mutation
      }
    })()
  }

  const confirmAccept = () => {
    void (async () => {
      try {
        await onOutcome('accettato')
        setAcceptOpen(false)
        setDetailOpen(false)
        void navigate(`/calendario?companyId=${encodeURIComponent(company.id)}`)
      } catch {
        // Resta sulla pagina: l'errore è già mostrato dal toast della mutation
      }
    })()
  }

  if (!isAdmin) {
    const overdue = isCallbackOverdue(company.callback_at)
    const lastNote = company.notes[0] ?? null
    const inPool = company.assignee_id === null
    const mine = company.assignee_id === profile.id
    const canRelease = mine && history.length === 0 && Boolean(onRelease)
    const atClaimLimit = claimedCount >= claimLimit
    const canClaim = inPool && Boolean(onClaim)

    return (
      <>
        <article
          className={`rounded-xl border bg-surface p-3 shadow-card md:p-3.5 ${statusEdgeClass[company.status]} ${
            overdue ? 'border-danger-dot/50' : 'border-line'
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 className="truncate text-[15px] font-semibold tracking-tight text-ink md:text-base">
                {company.name}
              </h2>
              <p className="mt-0.5 truncate text-[13px] text-muted">
                {company.city} ({company.province})
              </p>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1">
              <CompanyStatusBadge status={company.status} />
              {overdue ? (
                <span className="rounded-full bg-danger-bg px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-danger-fg">
                  In ritardo
                </span>
              ) : null}
            </div>
          </div>

          {company.phone ? (
            <p className="mt-2 truncate text-[15px] font-semibold tabular-nums text-ink md:text-base">
              {company.phone}
            </p>
          ) : (
            <p className="mt-2 text-[13px] text-muted">Nessun telefono</p>
          )}

          {lastNote ? (
            <p className="mt-2 line-clamp-2 rounded-lg bg-canvas px-2.5 py-1.5 text-[13px] text-ink">
              <span className="font-semibold text-muted">Nota · </span>
              {lastNote.body}
            </p>
          ) : null}

          {attempts > 0 ? (
            <p className="mt-1 text-xs font-medium text-muted">Tentativo n. {attempts}</p>
          ) : null}

          <div className="mt-2.5 grid grid-cols-2 gap-2">
            {telHref(company.phone, company.phone_e164) ? (
              <a
                href={telHref(company.phone, company.phone_e164)!}
                className="btn-primary-solid inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl text-sm font-semibold"
              >
                Chiama
              </a>
            ) : (
              <span className="inline-flex min-h-10 items-center justify-center rounded-xl border border-line text-sm text-muted">
                —
              </span>
            )}
            <Button
              variant="secondary"
              className="min-h-10 border border-line text-sm font-semibold"
              onClick={() => setDetailOpen(true)}
            >
              Mostra
            </Button>
          </div>
          {company.status === 'accettato' ? (
            <Button className={`mt-2 min-h-10 w-full ${outcomeButtonClass('pagato')}`} disabled={busy} onClick={() => setPayOpen(true)}>
              Segna pagato
            </Button>
          ) : null}
        </article>

        <Drawer
          open={detailOpen}
          title={company.name}
          description={`${company.city} (${company.province}) · ${company.region}`}
          onClose={() => {
            setHistoryOpen(false)
            setDetailOpen(false)
          }}
        >
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <CompanyStatusBadge status={company.status} />
              {overdue ? (
                <span className="rounded-full bg-danger-bg px-2.5 py-1 text-xs font-semibold text-danger-fg">
                  In ritardo
                </span>
              ) : null}
              {attempts > 0 ? (
                <span className="rounded-full bg-quiet-bg px-2.5 py-1 text-xs font-semibold text-quiet-fg">
                  Tentativo n. {attempts}
                </span>
              ) : null}
              {inPool ? (
                <span className="rounded-full bg-quiet-bg px-2.5 py-1 text-xs font-medium text-quiet-fg">Nel pool</span>
              ) : mine ? (
                <span className="rounded-full bg-primary-50 px-2.5 py-1 text-xs font-medium text-primary-700">
                  Assegnata a te
                </span>
              ) : null}
            </div>

            <dl className="grid gap-3 sm:grid-cols-2 text-[15px]">
              <div>
                <dt className="text-xs font-semibold uppercase tracking-[0.06em] text-muted">Dipendenti</dt>
                <dd className="mt-1 tabular-nums text-ink">{company.employees ?? '—'}</dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-xs font-semibold uppercase tracking-[0.06em] text-muted">Indirizzo</dt>
                <dd className="mt-1 text-ink">{company.address || '—'}</dd>
              </div>
              {company.callback_at ? (
                <div className="sm:col-span-2">
                  <dt className="text-xs font-semibold uppercase tracking-[0.06em] text-muted">Richiamo</dt>
                  <dd className={`mt-1 ${overdue ? 'font-semibold text-danger-fg' : 'text-ink'}`}>
                    {formatDateTime(company.callback_at)}
                  </dd>
                </div>
              ) : null}
            </dl>

            <CompanyContactActions phone={company.phone} email={company.email} website={company.website} />

            {canClaim ? (
              <div>
                <Button
                  className="min-h-12 w-full"
                  disabled={busy || atClaimLimit}
                  onClick={() => onClaim?.()}
                >
                  Prendi in carico
                </Button>
                {atClaimLimit ? (
                  <p className="mt-1.5 text-sm text-muted">
                    Hai raggiunto il limite di {claimLimit} aziende in carico. Rilascia o chiudi alcune schede
                    prima di prenderne altre.
                  </p>
                ) : null}
              </div>
            ) : null}

            {canRelease ? (
              <Button variant="secondary" className="min-h-11 w-full border border-line" disabled={busy} onClick={() => onRelease?.()}>
                Rilascia nel pool
              </Button>
            ) : null}

            {company.status === 'accettato' ? (
              <Button className={`min-h-12 w-full ${outcomeButtonClass('pagato')}`} disabled={busy} onClick={() => setPayOpen(true)}>
                Segna pagato
              </Button>
            ) : null}

            <section className="space-y-3">
              <div>
                <label className="block text-sm font-medium text-ink" htmlFor={`nota-${company.id}`}>
                  Nota (facoltativa)
                </label>
                <textarea
                  id={`nota-${company.id}`}
                  value={note}
                  rows={2}
                  maxLength={2000}
                  disabled={busy}
                  placeholder="Nota prima dell’esito"
                  className="mt-1.5 w-full min-h-11 rounded-xl border border-line bg-surface px-3 py-2.5 text-base text-ink shadow-sm outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 disabled:bg-canvas"
                  onChange={(event) => onNote(event.target.value)}
                />
              </div>
              <div>
                <p className="mb-2 text-sm font-semibold text-ink">Registra esito</p>
                <div className="grid grid-cols-2 gap-2.5">
                  {OUTCOMES.map((item) => (
                    <Button
                      key={item.outcome}
                      variant="ghost"
                      className={`w-full ${outcomeButtonClass(item.outcome)}`}
                      disabled={busy}
                      onClick={() => handleOutcome(item.outcome)}
                    >
                      {item.label}
                    </Button>
                  ))}
                  <Button
                    variant="ghost"
                    className={`col-span-2 w-full ${outcomeButtonClass('da_richiamare')}`}
                    disabled={busy}
                    onClick={onCallback}
                  >
                    Da richiamare
                  </Button>
                </div>
              </div>
              {undoable && onUndo ? (
                <Button variant="ghost" className="min-h-11 w-full" disabled={busy} onClick={() => onUndo(undoable.id)}>
                  Annulla ultimo esito
                </Button>
              ) : null}
            </section>

            {lastNote ? (
              <div className="rounded-xl bg-primary-50/70 px-3 py-2.5 dark:bg-primary-100/40">
                <p className="text-xs font-semibold uppercase tracking-[0.06em] text-primary-700">Ultima nota</p>
                <p className="mt-1 text-[15px] text-ink">{lastNote.body}</p>
                <p className="mt-1 text-xs text-muted">
                  {displayAuthorName(lastNote.author_id, lastNote.author_name, people)} · {formatDateTime(lastNote.created_at)}
                </p>
              </div>
            ) : null}

            <div className="border-t border-line pt-4">
              <button
                type="button"
                className="flex w-full items-center justify-between text-left"
                onClick={() => setHistoryOpen((open) => !open)}
              >
                <h3 className="text-sm font-semibold text-ink">Storico chiamate ({history.length})</h3>
                <ChevronDown
                  className={`h-4 w-4 text-muted transition-transform ${historyOpen ? 'rotate-180' : ''}`}
                  aria-hidden="true"
                />
              </button>
              {historyOpen ? (
                history.length === 0 ? (
                  <p className="mt-2 text-[15px] text-muted">Nessuna chiamata registrata.</p>
                ) : (
                  <ul className="mt-2 space-y-2">
                    {history.map((log) => {
                      const caller = people.find((person) => person.id === log.user_id)
                      return (
                        <li key={log.id} className="rounded-xl bg-canvas px-3 py-2 text-[15px] text-ink">
                          <p className="font-medium text-ink">
                            {statusLabel(log.outcome)}
                            <span className="ml-2 font-normal text-muted">{formatDateTime(log.created_at)}</span>
                          </p>
                          <p className="mt-0.5 text-xs text-muted">
                            {caller?.full_name ?? 'Collaboratore'}
                          </p>
                          {log.note ? <p className="mt-0.5 text-muted">{log.note}</p> : null}
                          {log.callback_at ? (
                            <p className="mt-0.5 text-xs text-muted">Richiamo {formatDateTime(log.callback_at)}</p>
                          ) : null}
                        </li>
                      )
                    })}
                  </ul>
                )
              ) : null}
            </div>

            {onDelete && mine ? (
              <div className="border-t border-line pt-4">
                <Button
                  variant="danger"
                  className="min-h-12 w-full"
                  disabled={busy || deleting}
                  onClick={() => setDeleteOpen(true)}
                >
                  Elimina azienda
                </Button>
                <p className="mt-2 text-xs text-muted">
                  Usa solo se non è un target: viene cancellata da tutto il gestionale.
                </p>
              </div>
            ) : null}
          </div>
        </Drawer>

        <Modal
          open={acceptOpen}
          title="Fissare un appuntamento?"
          description={`Confermi l’accettazione di ${company.name}? Verrai portato al calendario per scegliere data e orario.`}
          onClose={() => setAcceptOpen(false)}
          footer={
            <>
              <Button variant="secondary" onClick={() => setAcceptOpen(false)}>
                Annulla
              </Button>
              <Button onClick={confirmAccept} disabled={busy}>
                Sì, vai al calendario
              </Button>
            </>
          }
        >
          <p className="text-[15px] text-muted">
            L’esito resta Accettato. Quando scegli l’orario serve il cellulare WhatsApp, per mandare il link della call. Se torni indietro senza fissarla, l’azienda non viene eliminata.
          </p>
        </Modal>

        <Modal
          open={payOpen}
          title="Segnare come pagato?"
          description={`${company.name} esce da Accettato. In statistica conta come call chiusa e pagata.`}
          onClose={() => !busy && setPayOpen(false)}
          footer={
            <>
              <Button variant="secondary" onClick={() => setPayOpen(false)} disabled={busy}>
                Annulla
              </Button>
              <Button onClick={confirmPaid} disabled={busy}>
                Sì, è pagato
              </Button>
            </>
          }
        >
          <p className="text-[15px] text-muted">
            Usalo solo se la call è andata bene e hanno pagato. Accettato resta la call fissata.
          </p>
        </Modal>

        <Modal
          open={deleteOpen}
          title="Eliminare questa azienda?"
          description={`${company.name} verrà cancellata dappertutto. L’operazione non si può annullare.`}
          onClose={() => {
            if (!deleting) setDeleteOpen(false)
          }}
          footer={
            <>
              <Button variant="secondary" disabled={deleting} onClick={() => setDeleteOpen(false)}>
                Annulla
              </Button>
              <Button
                variant="danger"
                loading={deleting}
                onClick={() => {
                  void (async () => {
                    if (!onDelete) return
                    setDeleting(true)
                    try {
                      await onDelete()
                      setDeleteOpen(false)
                      setDetailOpen(false)
                    } catch {
                      // toast gestito dalla mutation
                    } finally {
                      setDeleting(false)
                    }
                  })()
                }}
              >
                Sì, elimina
              </Button>
            </>
          }
        >
          <p className="text-[15px] text-muted">
            Conferma solo se l’azienda non è un target commerciale.
          </p>
        </Modal>
      </>
    )
  }

  return (
    <>
      <article className={`card-surface p-4 ${statusEdgeClass[company.status]}`}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="break-words text-base font-semibold tracking-tight text-ink">{company.name}</h2>
            <p className="text-[13px] text-muted">
              {company.city} ({company.province}) · {company.region}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <CompanyStatusBadge status={company.status} />
            {attempts > 0 ? (
              <span className="rounded-full bg-quiet-bg px-2.5 py-1 text-xs font-semibold text-quiet-fg">
                Tentativo n. {attempts}
              </span>
            ) : null}
          </div>
        </div>

        <p className="mt-2 break-words text-lg font-semibold tabular-nums text-ink">{company.phone || '—'}</p>
        {phoneLink ? (
          <a
            href={phoneLink}
            className="btn-primary-solid mt-2 inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold"
          >
            Chiama
          </a>
        ) : null}

        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[13px] text-muted">
          {site ? (
            <a href={site} target="_blank" rel="noreferrer" className="text-primary-700 hover:underline">
              {websiteLabel(company.website)}
            </a>
          ) : null}
          <span>Assegnata a {companyAssigneeLabel(company.assignee_id, people)}</span>
          {company.callback_at ? <span>Richiamo {formatDateTime(company.callback_at)}</span> : null}
        </div>

        <label className="mt-3 block text-sm font-medium text-ink" htmlFor={`nota-admin-${company.id}`}>
          Nota (facoltativa)
        </label>
        <textarea
          id={`nota-admin-${company.id}`}
          value={note}
          rows={2}
          maxLength={2000}
          disabled={busy}
          placeholder="Nota prima dell’esito"
          className="mt-1 w-full min-h-11 rounded-xl border border-line bg-surface px-3 py-2.5 text-base text-ink shadow-sm outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-500/20 disabled:bg-canvas"
          onChange={(event) => onNote(event.target.value)}
        />

        <div className="mt-3 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          {OUTCOMES.map((item) => (
            <Button
              key={item.outcome}
              variant="secondary"
              className={`w-full sm:w-auto ${outcomeButtonClass(item.outcome)}`}
              disabled={busy}
              onClick={() => handleOutcome(item.outcome)}
            >
              {item.label}
            </Button>
          ))}
          <Button
            variant="secondary"
            className={`col-span-2 w-full sm:w-auto ${outcomeButtonClass('da_richiamare')}`}
            disabled={busy}
            onClick={onCallback}
          >
            Da richiamare
          </Button>
          {company.status === 'accettato' ? (
            <Button
              variant="secondary"
              className={`col-span-2 w-full sm:w-auto ${outcomeButtonClass('pagato')}`}
              disabled={busy}
              onClick={() => setPayOpen(true)}
            >
              Segna pagato
            </Button>
          ) : null}
        </div>

        <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1">
            <Select
              label="Riassegna"
              value={company.assignee_id ?? ''}
              disabled={busy || !onAssign}
              onChange={(event) => {
                const value = event.target.value
                if (value && value !== company.assignee_id) onAssign?.(value)
              }}
            >
              <option value="">Nel pool</option>
              {options.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.active ? person.full_name : `${person.full_name} (disattivo)`}
                </option>
              ))}
            </Select>
          </div>
          {company.assignee_id ? (
            <Button variant="secondary" className="min-h-11" disabled={busy || !onRelease} onClick={() => onRelease?.()}>
              Libera
            </Button>
          ) : null}
        </div>
      </article>

      <Modal
        open={acceptOpen}
        title="Fissare un appuntamento?"
        description={`Confermi l’accettazione di ${company.name}? Verrai portato al calendario per scegliere data e orario.`}
        onClose={() => setAcceptOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setAcceptOpen(false)}>
              Annulla
            </Button>
            <Button onClick={confirmAccept} disabled={busy}>
              Sì, vai al calendario
            </Button>
          </>
        }
      >
        <p className="text-[15px] text-muted">
          L’esito resta Accettato. Quando scegli l’orario serve il cellulare WhatsApp, per mandare il link della call. Se torni indietro senza fissarla, l’azienda non viene eliminata.
        </p>
      </Modal>

      <Modal
        open={payOpen}
        title="Segnare come pagato?"
        description={`${company.name} esce da Accettato. In statistica conta come call chiusa e pagata.`}
        onClose={() => !busy && setPayOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setPayOpen(false)} disabled={busy}>
              Annulla
            </Button>
            <Button onClick={confirmPaid} disabled={busy}>
              Sì, è pagato
            </Button>
          </>
        }
      >
        <p className="text-[15px] text-muted">
          Usalo solo se la call è andata bene e hanno pagato. Accettato resta la call fissata.
        </p>
      </Modal>
    </>
  )
}

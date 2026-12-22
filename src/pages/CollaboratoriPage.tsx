import { useMemo, useState } from 'react'
import { Plus } from 'lucide-react'
import {
  ActiveCollaboratorModal,
  ApproveCollaboratorModal,
  CreateCollaboratorModal,
  EditCollaboratorModal,
} from '../components/collaborators/CollaboratorModals'
import { SectorAccessToggles } from '../components/collaborators/SectorAccessToggles'
import { PageHeader } from '../components/layout/PageHeader'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { EmptyState } from '../components/ui/EmptyState'
import { Modal } from '../components/ui/Modal'
import { Spinner } from '../components/ui/Spinner'
import { Table, type Column } from '../components/ui/Table'
import {
  useCollaborators,
  useDecideSignup,
  useDeleteCollaborator,
  useSetCollaboratorSettori,
} from '../hooks/useCollaborators'
import { useSector } from '../lib/sector'
import { useProfile } from '../hooks/useProfile'
import { roleLabel } from '../lib/labels'
import { errorMessage } from '../lib/validators'
import type { Collaborator } from '../types'

type Dialog =
  | { type: 'closed' }
  | { type: 'create' }
  | { type: 'approve'; collaborator: Collaborator }
  | { type: 'edit'; collaborator: Collaborator }
  | { type: 'active'; collaborator: Collaborator }
  | { type: 'delete'; collaborator: Collaborator }

type Filter = 'active' | 'all'

export function CollaboratoriPage() {
  const { profile } = useProfile()
  const { settori } = useSector()
  const query = useCollaborators()
  const decide = useDecideSignup()
  const setSettori = useSetCollaboratorSettori()
  const remove = useDeleteCollaborator()
  const [dialog, setDialog] = useState<Dialog>({ type: 'closed' })
  const [filter, setFilter] = useState<Filter>('active')
  const close = () => setDialog({ type: 'closed' })

  const saveSettori = (collaborator: Collaborator, settoreIds: string[]) => {
    if (profile?.id === collaborator.id) return
    if (collaborator.role === 'admin') return
    void setSettori.mutate({ collaborator, settore_ids: settoreIds })
  }

  const pending = useMemo(
    () => (query.data ?? []).filter((row) => row.approval_status === 'pending'),
    [query.data],
  )

  const rows = useMemo(() => {
    const list = (query.data ?? []).filter((row) => row.approval_status !== 'pending')
    if (filter === 'active') return list.filter((row) => row.active)
    return list
  }, [filter, query.data])

  const inactiveCount = (query.data ?? []).filter(
    (row) => row.approval_status !== 'pending' && !row.active,
  ).length

  const columns: Column<Collaborator>[] = [
    {
      key: 'name',
      header: 'Nome',
      cell: (row) => (
        <div className="min-w-0">
          <p className="truncate font-medium text-ink">
            {row.full_name || '—'}
            {profile?.id === row.id ? (
              <span className="ml-1.5 text-xs font-medium text-muted">(tu)</span>
            ) : null}
          </p>
          <p className="mt-0.5 truncate text-xs text-muted md:hidden">{row.email}</p>
        </div>
      ),
    },
    {
      key: 'email',
      header: 'Email di accesso',
      hideOnMobile: true,
      cell: (row) => <span className="break-all text-[13px] text-muted">{row.email}</span>,
    },
    {
      key: 'role',
      header: 'Ruolo',
      cell: (row) => (
        <Badge variant={row.role === 'admin' ? 'info' : 'neutral'}>{roleLabel(row.role)}</Badge>
      ),
    },
    {
      key: 'settori',
      header: 'Settori',
      hideOnMobile: true,
      cell: (row) => {
        const self = profile?.id === row.id
        if (row.role === 'admin') {
          return <span className="text-xs text-muted">Tutti</span>
        }
        return (
          <SectorAccessToggles
            compact
            settori={settori}
            selected={row.settore_ids}
            disabled={self}
            saving={setSettori.isPending && setSettori.variables?.collaborator.id === row.id}
            onChange={(ids) => {
              if (ids.length === 0) return
              if (
                ids.length === row.settore_ids.length &&
                ids.every((id) => row.settore_ids.includes(id))
              ) {
                return
              }
              saveSettori(row, ids)
            }}
          />
        )
      },
    },
    {
      key: 'status',
      header: 'Stato',
      cell: (row) => (
        <Badge variant={row.active ? 'success' : 'danger'}>{row.active ? 'Attivo' : 'Disattivo'}</Badge>
      ),
    },
    {
      key: 'companies',
      header: 'Aziende',
      className: 'text-right',
      cell: (row) => <span className="tabular-nums">{row.assigned_companies}</span>,
    },
    {
      key: 'calls',
      header: 'Call',
      className: 'text-right',
      cell: (row) => (
        <span className="tabular-nums text-muted">
          {row.calls_accepted}/{row.calls_total}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Azioni',
      className: 'text-right',
      hideOnMobile: true,
      cell: (row) => {
        const self = profile?.id === row.id
        return (
          <div className="flex justify-end gap-1">
            <Button variant="ghost" className="px-2" onClick={() => setDialog({ type: 'edit', collaborator: row })}>
              Modifica
            </Button>
            <Button
              variant="ghost"
              className="px-2"
              disabled={self}
              title={self ? 'Non puoi disattivare il tuo account' : undefined}
              onClick={() => setDialog({ type: 'active', collaborator: row })}
            >
              {row.active ? 'Disattiva' : 'Attiva'}
            </Button>
            <Button
              variant="ghost"
              className="px-2 text-danger-fg"
              disabled={self}
              title={self ? 'Non puoi eliminare il tuo account' : 'Elimina l’accesso per sempre'}
              onClick={() => setDialog({ type: 'delete', collaborator: row })}
            >
              Elimina
            </Button>
          </div>
        )
      },
    },
  ]

  return (
    <section>
      <PageHeader
        title="Collaboratori"
        description="Gestisci accessi e scegli chi può usare Edilizia e/o Centri estetici. Clicca i settori in elenco per collegarli o scollegarli."
        action={
          <Button onClick={() => setDialog({ type: 'create' })}>
            <Plus className="h-4 w-4" />
            Nuovo collaboratore
          </Button>
        }
      />

      <section className="card-surface mb-4 p-4 sm:p-5">
        <h2 className="text-base font-semibold tracking-tight text-ink">Richieste in attesa</h2>
        <p className="mt-1 text-sm text-muted">
          Una registrazione non entra da sola. Accettala qui, oppure rifiutala.
        </p>
        {query.isSuccess && pending.length === 0 ? (
          <p className="mt-3 text-sm text-muted">Nessuna richiesta. Non ci sono collaboratori da accettare.</p>
        ) : null}
        {pending.length > 0 ? (
          <ul className="mt-3 space-y-2">
            {pending.map((row) => (
              <li
                key={row.id}
                className="flex flex-col gap-3 rounded-xl border border-line bg-canvas px-3 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium text-ink">{row.full_name || '—'}</p>
                  <p className="truncate text-sm text-muted">{row.email}</p>
                  <div className="mt-1">
                    <Badge variant={row.role === 'admin' ? 'info' : 'neutral'}>
                      Vuole entrare come {roleLabel(row.role).toLowerCase()}
                    </Badge>
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button
                    className="min-h-11 flex-1 sm:flex-none"
                    onClick={() => setDialog({ type: 'approve', collaborator: row })}
                  >
                    Accetta
                  </Button>
                  <Button
                    variant="secondary"
                    className="min-h-11 flex-1 sm:flex-none"
                    loading={decide.isPending && decide.variables?.user_id === row.id && !decide.variables.accept}
                    onClick={() => decide.mutate({ user_id: row.id, accept: false })}
                  >
                    Rifiuta
                  </Button>
                  <Button
                    variant="danger"
                    className="min-h-11 flex-1 sm:flex-none"
                    onClick={() => setDialog({ type: 'delete', collaborator: row })}
                  >
                    Elimina
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button
          variant={filter === 'active' ? 'primary' : 'secondary'}
          className="min-h-10 px-3 text-sm"
          onClick={() => setFilter('active')}
        >
          Attivi
          {query.isSuccess ? (
            <span className="ml-1.5 tabular-nums opacity-80">
              {(query.data ?? []).filter((row) => row.active).length}
            </span>
          ) : null}
        </Button>
        <Button
          variant={filter === 'all' ? 'primary' : 'secondary'}
          className="min-h-10 px-3 text-sm"
          onClick={() => setFilter('all')}
        >
          Tutti
          {query.isSuccess ? (
            <span className="ml-1.5 tabular-nums opacity-80">{(query.data ?? []).length}</span>
          ) : null}
        </Button>
        {filter === 'active' && inactiveCount > 0 ? (
          <p className="text-sm text-muted">{inactiveCount} account disattivati nascosti</p>
        ) : null}
      </div>

      {query.isPending ? (
        <div className="flex justify-center py-24">
          <Spinner className="h-8 w-8 text-primary-600" />
        </div>
      ) : null}

      {query.isError ? (
        <EmptyState
          title="Impossibile caricare i collaboratori"
          description={errorMessage(query.error)}
          action={<Button onClick={() => void query.refetch()}>Riprova</Button>}
        />
      ) : null}

      {query.isSuccess && rows.length === 0 ? (
        <EmptyState
          title={filter === 'active' ? 'Nessun account attivo' : 'Nessun collaboratore'}
          description={
            filter === 'active'
              ? 'Passa a “Tutti” per vedere gli account disattivati, oppure crea un nuovo accesso.'
              : 'Crea il primo account con email e password.'
          }
          action={
            <Button onClick={() => setDialog({ type: 'create' })}>
              <Plus className="h-4 w-4" />
              Nuovo collaboratore
            </Button>
          }
        />
      ) : null}

      {query.isSuccess && rows.length > 0 ? (
        <Table
          columns={columns}
          rows={rows}
          getRowKey={(row) => row.id}
          rowClassName={(row) => (row.active ? '' : 'opacity-70')}
          renderMobileCard={(row) => {
            const self = profile?.id === row.id
            return (
              <div className={`card-surface p-4 ${row.active ? '' : 'opacity-70'}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-semibold tracking-tight text-ink">
                      {row.full_name || '—'}
                      {self ? <span className="ml-1.5 text-xs font-medium text-muted">(tu)</span> : null}
                    </p>
                    <p className="mt-1 break-all text-[15px] text-muted">{row.email}</p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <Badge variant={row.role === 'admin' ? 'info' : 'neutral'}>{roleLabel(row.role)}</Badge>
                    <Badge variant={row.active ? 'success' : 'danger'}>
                      {row.active ? 'Attivo' : 'Disattivo'}
                    </Badge>
                  </div>
                </div>
                {row.role === 'collaboratore' ? (
                  <div className="mt-4">
                    <p className="text-xs font-medium text-muted">Settori</p>
                    <div className="mt-2">
                      <SectorAccessToggles
                        settori={settori}
                        selected={row.settore_ids}
                        disabled={self}
                        saving={setSettori.isPending && setSettori.variables?.collaborator.id === row.id}
                        onChange={(ids) => {
                          if (ids.length === 0) return
                          saveSettori(row, ids)
                        }}
                      />
                    </div>
                  </div>
                ) : null}
                <dl className="mt-4 grid grid-cols-2 gap-3 text-[15px]">
                  <div>
                    <dt className="text-xs text-muted">Aziende assegnate</dt>
                    <dd className="mt-1 tabular-nums text-ink">{row.assigned_companies}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">Call accettate / totali</dt>
                    <dd className="mt-1 tabular-nums text-ink">
                      {row.calls_accepted}/{row.calls_total}
                    </dd>
                  </div>
                </dl>
                <div className="mt-4 grid grid-cols-2 gap-2">
                  <Button
                    variant="secondary"
                    className="min-h-11"
                    onClick={() => setDialog({ type: 'edit', collaborator: row })}
                  >
                    Modifica
                  </Button>
                  <Button
                    variant="secondary"
                    className="min-h-11"
                    disabled={self}
                    title={self ? 'Non puoi disattivare il tuo account' : undefined}
                    onClick={() => setDialog({ type: 'active', collaborator: row })}
                  >
                    {row.active ? 'Disattiva' : 'Attiva'}
                  </Button>
                  <Button
                    variant="danger"
                    className="col-span-2 min-h-11"
                    disabled={self}
                    onClick={() => setDialog({ type: 'delete', collaborator: row })}
                  >
                    Elimina accesso
                  </Button>
                </div>
              </div>
            )
          }}
        />
      ) : null}

      <CreateCollaboratorModal open={dialog.type === 'create'} onClose={close} />
      <ApproveCollaboratorModal
        collaborator={dialog.type === 'approve' ? dialog.collaborator : null}
        onClose={close}
      />
      <EditCollaboratorModal
        collaborator={dialog.type === 'edit' ? dialog.collaborator : null}
        self={dialog.type === 'edit' && dialog.collaborator.id === profile?.id}
        onClose={close}
      />
      <ActiveCollaboratorModal collaborator={dialog.type === 'active' ? dialog.collaborator : null} onClose={close} />
      <Modal
        open={dialog.type === 'delete'}
        title="Eliminare l’accesso"
        description={
          dialog.type === 'delete'
            ? `${dialog.collaborator.full_name || dialog.collaborator.email} non potrà più entrare, nemmeno se è già dentro.`
            : undefined
        }
        onClose={() => {
          if (remove.isPending) return
          close()
        }}
        footer={
          <>
            <Button variant="secondary" disabled={remove.isPending} onClick={close}>
              Annulla
            </Button>
            <Button
              variant="danger"
              loading={remove.isPending}
              onClick={() => {
                if (dialog.type !== 'delete') return
                void remove.mutateAsync(dialog.collaborator.id).then(() => close()).catch(() => undefined)
              }}
            >
              Elimina per sempre
            </Button>
          </>
        }
      >
        <p className="text-sm text-muted">
          Le aziende restano. Lo storico delle chiamate resta, senza più questo account. L’operazione non si può
          annullare.
        </p>
      </Modal>
    </section>
  )
}

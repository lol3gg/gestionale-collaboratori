import { useEffect, useState, type FormEvent } from 'react'
import { useProfile } from '../../hooks/useProfile'
import { useSector, type Settore } from '../../lib/sector'
import { sectorAccentHex } from '../../lib/sectorColor'
import {
  useCreateCollaborator,
  useDecideSignup,
  useResetCollaboratorPassword,
  useSetCollaboratorActive,
  useSetCollaboratorSettori,
  useUpdateCollaborator,
} from '../../hooks/useCollaborators'
import { SectorAccessToggles } from './SectorAccessToggles'
import type { FieldErrors } from '../../lib/validators'
import { validateEmail, validateFullName, validatePassword, validateRole } from '../../lib/validators'
import type { Collaborator, UserRole } from '../../types'
import { Button } from '../ui/Button'
import { Input, Select } from '../ui/Input'
import { Modal } from '../ui/Modal'

function hasErrors(errors: FieldErrors): boolean {
  return Object.keys(errors).length > 0
}

function SectorChecks({
  selected,
  onChange,
  error,
}: {
  selected: string[]
  onChange: (ids: string[]) => void
  error?: string
}) {
  const { settori } = useSector()
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium text-ink">Settori autorizzati</legend>
      <p className="text-xs text-muted">L’utente vedrà solo le sezioni attive qui sotto.</p>
      <SectorAccessToggles settori={settori} selected={selected} onChange={onChange} />
      {error ? <p className="text-sm text-danger-fg">{error}</p> : null}
    </fieldset>
  )
}

export function CollaboratorSettoriCellButton({
  collaborator,
  settori,
  disabled,
  onConfigure,
}: {
  collaborator: Collaborator
  settori: Settore[]
  disabled?: boolean
  onConfigure: () => void
}) {
  const assigned = settori.filter((item) => item.attivo && collaborator.settore_ids.includes(item.id))

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={(event) => {
        event.stopPropagation()
        onConfigure()
      }}
      className="flex w-full min-w-0 flex-col items-start gap-1 rounded-lg border border-transparent px-2 py-1.5 text-left transition hover:border-line hover:bg-canvas disabled:cursor-not-allowed disabled:opacity-50"
      title="Gestisci settori"
    >
      <span className="flex flex-wrap gap-1">
        {assigned.length === 0 ? (
          <span className="text-xs font-medium text-muted">Nessun settore</span>
        ) : (
          assigned.map((item) => (
            <span
              key={item.id}
              className="rounded-full px-2 py-0.5 text-[11px] font-semibold text-white"
              style={{ backgroundColor: sectorAccentHex(item.slug, item.colore) }}
            >
              {item.nome}
            </span>
          ))
        )}
      </span>
      <span className="text-[11px] font-semibold text-primary-600 underline-offset-2 hover:underline">
        {disabled ? '—' : 'Clicca per modificare'}
      </span>
    </button>
  )
}

export function CollaboratorSectorsModal({
  collaborator,
  onClose,
}: {
  collaborator: Collaborator | null
  onClose: () => void
}) {
  const { settori } = useSector()
  const setSettori = useSetCollaboratorSettori()
  const [settoreIds, setSettoreIds] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!collaborator) return
    setSettoreIds(collaborator.settore_ids)
    setError(null)
  }, [collaborator])

  const busy = setSettori.isPending

  const save = () => {
    if (!collaborator) return
    if (settoreIds.length === 0) {
      setError('Attiva almeno un settore, oppure disattiva l’account.')
      return
    }
    setError(null)
    void setSettori
      .mutateAsync({ collaborator, settore_ids: settoreIds })
      .then(() => onClose())
      .catch(() => undefined)
  }

  return (
    <Modal
      open={collaborator !== null}
      title="Settori autorizzati"
      description={
        collaborator
          ? `Scegli a quali sezioni può accedere ${collaborator.full_name || collaborator.email}.`
          : undefined
      }
      onClose={() => {
        if (busy) return
        onClose()
      }}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Annulla
          </Button>
          <Button loading={busy} onClick={save}>
            Salva settori
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-muted">
          Come amministratore puoi attivare o disattivare <strong className="font-semibold text-ink">Edilizia</strong>{' '}
          e <strong className="font-semibold text-ink">Centri estetici</strong> in qualsiasi momento.
        </p>
        <SectorAccessToggles settori={settori} selected={settoreIds} onChange={setSettoreIds} saving={busy} />
        {error ? <p className="text-sm text-danger-fg">{error}</p> : null}
      </div>
    </Modal>
  )
}

export function ApproveCollaboratorModal({
  collaborator,
  onClose,
}: {
  collaborator: Collaborator | null
  onClose: () => void
}) {
  const { settori } = useSector()
  const decide = useDecideSignup()
  const [settoreIds, setSettoreIds] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const isCollaborator = collaborator?.role === 'collaboratore'

  useEffect(() => {
    if (!collaborator) return
    setSettoreIds([])
    setError(null)
  }, [collaborator])

  const busy = decide.isPending

  const submit = () => {
    if (!collaborator) return
    if (isCollaborator && settoreIds.length === 0) {
      setError('Seleziona almeno un settore')
      return
    }
    setError(null)
    void decide
      .mutateAsync({
        user_id: collaborator.id,
        accept: true,
        settore_ids: isCollaborator ? settoreIds : [],
      })
      .then(() => onClose())
      .catch(() => undefined)
  }

  return (
    <Modal
      open={collaborator !== null}
      title="Accetta accesso"
      description={
        collaborator
          ? `${collaborator.full_name || collaborator.email} potrà entrare nell’app dopo la conferma.`
          : undefined
      }
      onClose={() => {
        if (busy) return
        onClose()
      }}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Annulla
          </Button>
          <Button loading={busy} onClick={submit}>
            Accetta e attiva
          </Button>
        </>
      }
    >
      {isCollaborator ? (
        <div className="space-y-2">
          <p className="text-sm font-medium text-ink">A quali settori può accedere?</p>
          <SectorAccessToggles settori={settori} selected={settoreIds} onChange={setSettoreIds} saving={busy} />
          {error ? <p className="text-sm text-danger-fg">{error}</p> : null}
        </div>
      ) : (
        <p className="text-sm text-muted">Come amministratore avrà accesso a tutti i settori.</p>
      )}
    </Modal>
  )
}

export function CreateCollaboratorModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const create = useCreateCollaborator()
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState<UserRole>('collaboratore')
  const [settoreIds, setSettoreIds] = useState<string[]>([])
  const [settoreError, setSettoreError] = useState<string | null>(null)
  const [errors, setErrors] = useState<FieldErrors>({})

  useEffect(() => {
    if (!open) return
    setFullName('')
    setEmail('')
    setPassword('')
    setRole('collaboratore')
    setSettoreIds([])
    setSettoreError(null)
    setErrors({})
  }, [open])

  const requestClose = () => {
    if (create.isPending) return
    onClose()
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const nextErrors: FieldErrors = {}
    const nameError = validateFullName(fullName)
    const emailError = validateEmail(email)
    const passwordError = validatePassword(password)
    const nextRole = validateRole(role)
    if (nameError) nextErrors.full_name = nameError
    if (emailError) nextErrors.email = emailError
    if (passwordError) nextErrors.password = passwordError
    if (!nextRole) nextErrors.role = 'Seleziona un ruolo valido'
    const nextSettoreError =
      nextRole === 'collaboratore' && settoreIds.length === 0 ? 'Seleziona almeno un settore' : null
    setErrors(nextErrors)
    setSettoreError(nextSettoreError)
    if (hasErrors(nextErrors) || !nextRole || nextSettoreError) return

    try {
      await create.mutateAsync({
        full_name: fullName.trim(),
        email: email.trim().toLowerCase(),
        password,
        role: nextRole,
        settore_ids: nextRole === 'admin' ? [] : settoreIds,
      })
      onClose()
    } catch {
      // toast gestito dalla mutation
    }
  }

  return (
    <Modal
      open={open}
      title="Nuovo collaboratore"
      description="Crea un accesso reale: l’utente entrerà con questa email e password."
      onClose={requestClose}
      footer={
        <>
          <Button variant="secondary" onClick={requestClose} disabled={create.isPending}>
            Annulla
          </Button>
          <Button type="submit" form="create-collaborator" loading={create.isPending}>
            Crea accesso
          </Button>
        </>
      }
    >
      <form id="create-collaborator" className="space-y-4" onSubmit={(event) => void submit(event)} noValidate>
        <Input
          label="Nome completo"
          value={fullName}
          onChange={(event) => setFullName(event.target.value)}
          error={errors.full_name}
          autoComplete="name"
        />
        <Input
          label="Email di accesso"
          type="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          error={errors.email}
          autoComplete="username"
          hint="Usata per il login nell’app"
        />
        <Input
          label="Password"
          type="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          error={errors.password}
          autoComplete="new-password"
          hint="Minimo 6 caratteri"
        />
        <Select
          label="Ruolo"
          value={role}
          onChange={(event) => setRole(event.target.value === 'admin' ? 'admin' : 'collaboratore')}
          error={errors.role}
        >
          <option value="collaboratore">Collaboratore</option>
          <option value="admin">Amministratore</option>
        </Select>
        {role === 'collaboratore' ? (
          <SectorChecks selected={settoreIds} onChange={setSettoreIds} error={settoreError ?? undefined} />
        ) : null}
      </form>
    </Modal>
  )
}

export function EditCollaboratorModal({
  collaborator,
  self,
  onClose,
}: {
  collaborator: Collaborator | null
  self: boolean
  onClose: () => void
}) {
  const { profile } = useProfile()
  const update = useUpdateCollaborator()
  const resetPassword = useResetCollaboratorPassword()
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<UserRole>('collaboratore')
  const [dailyGoal, setDailyGoal] = useState('30')
  const [settoreIds, setSettoreIds] = useState<string[]>([])
  const [settoreError, setSettoreError] = useState<string | null>(null)
  const [newPassword, setNewPassword] = useState('')
  const [errors, setErrors] = useState<FieldErrors>({})
  const [goalError, setGoalError] = useState<string | null>(null)
  const [passwordError, setPasswordError] = useState<string | null>(null)

  useEffect(() => {
    if (!collaborator) return
    setFullName(collaborator.full_name)
    setEmail(collaborator.email)
    setRole(collaborator.role)
    setSettoreIds(collaborator.settore_ids ?? [])
    setSettoreError(null)
    setDailyGoal(String(collaborator.daily_goal ?? 30))
    setNewPassword('')
    setErrors({})
    setGoalError(null)
    setPasswordError(null)
  }, [collaborator])

  const busy = update.isPending || resetPassword.isPending

  const requestClose = () => {
    if (busy) return
    onClose()
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!collaborator || !profile) return
    const nextErrors: FieldErrors = {}
    const nameError = validateFullName(fullName)
    const emailError = validateEmail(email)
    const nextRole = self ? collaborator.role : validateRole(role)
    const goalNum = Number(dailyGoal)
    let nextGoalError: string | null = null
    if (!Number.isInteger(goalNum) || goalNum < 1 || goalNum > 500) {
      nextGoalError = 'Inserisci un obiettivo tra 1 e 500'
    }
    let nextPasswordError: string | null = null
    if (newPassword.trim()) {
      nextPasswordError = validatePassword(newPassword)
    }
    if (nameError) nextErrors.full_name = nameError
    if (emailError) nextErrors.email = emailError
    if (!nextRole) nextErrors.role = 'Seleziona un ruolo valido'
    const nextSettoreError =
      nextRole === 'collaboratore' && settoreIds.length === 0 ? 'Seleziona almeno un settore' : null
    setErrors(nextErrors)
    setGoalError(nextGoalError)
    setPasswordError(nextPasswordError)
    setSettoreError(nextSettoreError)
    if (hasErrors(nextErrors) || !nextRole || nextGoalError || nextPasswordError || nextSettoreError) return

    try {
      await update.mutateAsync({
        user_id: collaborator.id,
        actor_id: profile.id,
        full_name: fullName.trim(),
        email: email.trim().toLowerCase(),
        role: nextRole,
        daily_goal: goalNum,
        settore_ids: nextRole === 'admin' ? [] : settoreIds,
      })
      if (newPassword.trim()) {
        await resetPassword.mutateAsync({
          user_id: collaborator.id,
          password: newPassword,
          actor_id: profile.id,
        })
      }
      onClose()
    } catch {
      // toast gestito dalla mutation
    }
  }

  return (
    <Modal
      open={collaborator !== null}
      title="Modifica collaboratore"
      description="Aggiorna anagrafica, email di login o password."
      onClose={requestClose}
      footer={
        <>
          <Button variant="secondary" onClick={requestClose} disabled={busy}>
            Annulla
          </Button>
          <Button type="submit" form="edit-collaborator" loading={busy}>
            Salva
          </Button>
        </>
      }
    >
      <form id="edit-collaborator" className="space-y-4" onSubmit={(event) => void submit(event)} noValidate>
        <Input
          label="Nome completo"
          value={fullName}
          onChange={(event) => setFullName(event.target.value)}
          error={errors.full_name}
        />
        <Input
          label="Email di accesso"
          type="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          error={errors.email}
          hint="Cambiandola, l’utente dovrà usare la nuova email al login"
        />
        <Select
          label="Ruolo"
          value={role}
          disabled={self}
          hint={self ? 'Non puoi modificare il tuo ruolo' : undefined}
          error={errors.role}
          onChange={(event) => setRole(event.target.value === 'admin' ? 'admin' : 'collaboratore')}
        >
          <option value="collaboratore">Collaboratore</option>
          <option value="admin">Amministratore</option>
        </Select>
        {role === 'collaboratore' && !self ? (
          <SectorChecks selected={settoreIds} onChange={setSettoreIds} error={settoreError ?? undefined} />
        ) : null}
        <Input
          label="Obiettivo chiamate / giorno"
          type="number"
          min={1}
          max={500}
          value={dailyGoal}
          onChange={(event) => setDailyGoal(event.target.value)}
          error={goalError ?? undefined}
        />
        <Input
          label="Nuova password"
          type="password"
          value={newPassword}
          onChange={(event) => setNewPassword(event.target.value)}
          error={passwordError ?? undefined}
          autoComplete="new-password"
          hint="Lascia vuoto per non cambiarla · minimo 6 caratteri"
        />
      </form>
    </Modal>
  )
}

export function ActiveCollaboratorModal({
  collaborator,
  onClose,
}: {
  collaborator: Collaborator | null
  onClose: () => void
}) {
  const { profile } = useProfile()
  const setActive = useSetCollaboratorActive()
  const turningOff = collaborator?.active === true

  const requestClose = () => {
    if (setActive.isPending) return
    onClose()
  }

  const confirm = async () => {
    if (!collaborator || !profile) return
    try {
      await setActive.mutateAsync({
        user_id: collaborator.id,
        active: !collaborator.active,
        actor_id: profile.id,
      })
      onClose()
    } catch {
      // toast gestito dalla mutation
    }
  }

  return (
    <Modal
      open={collaborator !== null}
      title={turningOff ? 'Disattiva account' : 'Riattiva account'}
      description={
        collaborator
          ? turningOff
            ? `${collaborator.full_name || collaborator.email} non potrà più accedere.`
            : `Ripristina l’accesso per ${collaborator.full_name || collaborator.email}.`
          : undefined
      }
      onClose={requestClose}
      footer={
        <>
          <Button variant="secondary" onClick={requestClose} disabled={setActive.isPending}>
            Annulla
          </Button>
          <Button
            variant={turningOff ? 'danger' : 'primary'}
            loading={setActive.isPending}
            onClick={() => void confirm()}
          >
            {turningOff ? 'Disattiva' : 'Riattiva'}
          </Button>
        </>
      }
    >
      <p className="text-sm text-muted">
        {turningOff
          ? 'Se in questo momento è dentro il gestionale, la sessione si chiude. Non potrà più entrare finché non lo riattivi.'
          : 'L’account tornerà attivo e potrà accedere con email e password.'}
      </p>
    </Modal>
  )
}

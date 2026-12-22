import { Copy, Eye, EyeOff } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { useAuth } from '../../auth/AuthProvider'
import { fetchMyLoginPassword, setNewLoginPassword } from '../../lib/api'
import { roleLabel } from '../../lib/labels'
import { errorMessage, validatePassword } from '../../lib/validators'
import { Button } from '../ui/Button'
import { Input } from '../ui/Input'
import { useToast } from '../ui/Toast'
import type { Profile } from '../../types'

type AccountAccessCardProps = {
  profile: Profile
}

export function AccountAccessCard({ profile }: AccountAccessCardProps) {
  const toast = useToast()
  const { refreshProfile } = useAuth()
  const [password, setPassword] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [revealed, setRevealed] = useState(false)
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const reloadPassword = () => {
    setLoading(true)
    fetchMyLoginPassword()
      .then((value) => setPassword(value))
      .catch(() => setPassword(null))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    reloadPassword()
  }, [profile.id])

  const copyPassword = async () => {
    if (!password) return
    try {
      await navigator.clipboard.writeText(password)
      toast.success('Password copiata')
    } catch {
      toast.error('Impossibile copiare negli appunti')
    }
  }

  const submitNewPassword = async (event: FormEvent) => {
    event.preventDefault()
    setFormError(null)
    const pwdError = validatePassword(newPassword)
    if (pwdError) {
      setFormError(pwdError)
      return
    }
    if (newPassword !== confirmPassword) {
      setFormError('Le due password non coincidono')
      return
    }
    setSaving(true)
    try {
      await setNewLoginPassword(newPassword)
      setPassword(newPassword)
      setNewPassword('')
      setConfirmPassword('')
      setRevealed(true)
      toast.success('Nuova password impostata')
      await refreshProfile()
    } catch (caught) {
      setFormError(errorMessage(caught))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="rounded-2xl border border-line bg-surface p-5 shadow-card">
      <h2 className="text-sm font-semibold text-ink">Il tuo accesso</h2>
      <p className="mt-1 text-xs text-muted">
        Email e password per entrare nell’app. Se hai <strong className="font-medium text-ink">dimenticato la password</strong>{' '}
        ma sei ancora connesso, imposta quella nuova qui sotto senza la vecchia.
      </p>

      <dl className="mt-4 space-y-3 text-[15px]">
        <div>
          <dt className="text-xs font-semibold uppercase tracking-[0.06em] text-muted">Email</dt>
          <dd className="mt-1 break-all font-medium text-ink">{profile.email}</dd>
        </div>
        <div>
          <dd className="space-y-2">
            {loading ? (
              <p className="text-sm text-muted">Caricamento…</p>
            ) : password ? (
              <div className="flex flex-wrap items-end gap-2">
                <Input
                  label="Password salvata"
                  readOnly
                  className="max-w-xs font-mono text-sm"
                  type={revealed ? 'text' : 'password'}
                  value={password}
                />
                <Button
                  type="button"
                  variant="secondary"
                  className="min-h-11 px-3"
                  onClick={() => setRevealed((value) => !value)}
                  aria-label={revealed ? 'Nascondi password' : 'Mostra password'}
                >
                  {revealed ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </Button>
                <Button type="button" variant="secondary" className="min-h-11 px-3" onClick={() => void copyPassword()}>
                  <Copy className="h-4 w-4" />
                  Copia
                </Button>
              </div>
            ) : (
              <p className="text-sm text-muted">Imposta una nuova password qui sotto: verrà salvata e mostrata in questa pagina.</p>
            )}
          </dd>
        </div>
      </dl>

      <form className="mt-5 space-y-3 border-t border-line pt-5" onSubmit={(event) => void submitNewPassword(event)} noValidate>
        <h3 className="text-sm font-semibold text-ink">Imposta nuova password</h3>
        <p className="text-xs text-muted">
          Non serve inserire la vecchia password se sei già dentro l’app. Al prossimo accesso userai questa.
        </p>
        {formError ? (
          <p className="rounded-xl bg-danger-bg px-3 py-2.5 text-sm text-danger-fg" role="alert">
            {formError}
          </p>
        ) : null}
        <Input
          label="Nuova password"
          type="password"
          autoComplete="new-password"
          value={newPassword}
          onChange={(event) => setNewPassword(event.target.value)}
        />
        <Input
          label="Ripeti nuova password"
          type="password"
          autoComplete="new-password"
          value={confirmPassword}
          onChange={(event) => setConfirmPassword(event.target.value)}
        />
        <Button type="submit" className="w-full sm:w-auto" loading={saving}>
          Salva nuova password
        </Button>
      </form>

      <Button type="button" variant="ghost" className="mt-4 text-sm" onClick={reloadPassword}>
        Aggiorna dati
      </Button>
    </div>
  )
}
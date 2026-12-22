import { useEffect, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { X } from 'lucide-react'
import { setNewLoginPassword } from '../../lib/api'
import { roleLabel } from '../../lib/labels'
import { errorMessage, validatePassword } from '../../lib/validators'
import type { Profile } from '../../types'
import { Button } from '../ui/Button'
import { Input } from '../ui/Input'
import { useToast } from '../ui/Toast'

type ProfileSheetProps = {
  open: boolean
  profile: Profile
  onClose: () => void
}

export function ProfileSheet({ open, profile, onClose }: ProfileSheetProps) {
  const toast = useToast()
  const [nextPassword, setNextPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open) return
    setNextPassword('')
    setConfirmPassword('')
    setError(null)
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)
    const pwdError = validatePassword(nextPassword)
    if (pwdError) {
      setError(pwdError)
      return
    }
    if (nextPassword !== confirmPassword) {
      setError('Le password non coincidono')
      return
    }
    setSubmitting(true)
    try {
      await setNewLoginPassword(nextPassword)
      toast.success('Nuova password impostata')
      onClose()
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setSubmitting(false)
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-[55]">
      <button type="button" className="absolute inset-0 bg-ink/40 backdrop-blur-[2px]" aria-label="Chiudi" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Profilo"
        className="absolute inset-x-0 bottom-0 max-h-[92dvh] overflow-y-auto rounded-t-[1.25rem] bg-surface pb-[max(1rem,env(safe-area-inset-bottom))] shadow-lift animate-[sheet-up_180ms_ease-out] md:inset-auto md:right-6 md:top-20 md:bottom-auto md:max-h-[min(90vh,40rem)] md:w-full md:max-w-md md:rounded-2xl md:animate-[fade-in_150ms_ease-out]"
      >
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-line bg-surface px-5 py-4">
          <h2 className="text-lg font-semibold tracking-tight text-ink">Profilo</h2>
          <button
            type="button"
            className="flex h-10 w-10 items-center justify-center rounded-full bg-canvas text-ink"
            aria-label="Chiudi"
            onClick={onClose}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-5 px-5 py-5">
          <dl className="space-y-3 text-[15px]">
            <div>
              <dt className="text-xs font-semibold uppercase tracking-[0.06em] text-muted">Nome</dt>
              <dd className="mt-1 font-medium text-ink">{profile.full_name || '—'}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-[0.06em] text-muted">Email</dt>
              <dd className="mt-1 break-all text-ink">{profile.email}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-[0.06em] text-muted">Ruolo</dt>
              <dd className="mt-1 text-ink">{roleLabel(profile.role)}</dd>
            </div>
          </dl>

          <form className="space-y-3 border-t border-line pt-5" onSubmit={(event) => void submit(event)} noValidate>
            <h3 className="text-sm font-semibold text-ink">Nuova password</h3>
            <p className="text-xs text-muted">
              Non serve ricordare quella attuale finché sei dentro l’app. La vedi e la copi anche da{' '}
              <Link to="/impostazioni" className="font-medium text-primary-700 underline-offset-2 hover:underline" onClick={onClose}>
                Impostazioni
              </Link>
              .
            </p>
            {error ? (
              <p className="rounded-xl bg-danger-bg px-3 py-2.5 text-[15px] text-danger-fg" role="alert">
                {error}
              </p>
            ) : null}
            <Input
              label="Nuova password"
              type="password"
              autoComplete="new-password"
              value={nextPassword}
              onChange={(event) => setNextPassword(event.target.value)}
            />
            <Input
              label="Ripeti nuova password"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
            />
            <Button type="submit" className="w-full" loading={submitting}>
              Salva nuova password
            </Button>
          </form>
        </div>
      </div>
    </div>,
    document.body,
  )
}
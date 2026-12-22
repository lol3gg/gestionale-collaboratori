import { Copy, Eye, EyeOff } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useAuth } from '../../auth/AuthProvider'
import { fetchMyLoginPassword } from '../../lib/api'
import { roleLabel } from '../../lib/labels'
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

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    fetchMyLoginPassword()
      .then((value) => {
        if (!cancelled) setPassword(value)
      })
      .catch(() => {
        if (!cancelled) setPassword(null)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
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

  return (
    <div className="rounded-2xl border border-line bg-surface p-5 shadow-card">
      <h2 className="text-sm font-semibold text-ink">Il tuo accesso</h2>
      <p className="mt-1 text-xs text-muted">
        Email e password che usi per entrare nell’app (come {roleLabel(profile.role).toLowerCase()}).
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
              <div className="flex flex-wrap items-center gap-2">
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
              <p className="text-sm text-muted">
                Non ancora salvata. Apri il profilo (icona in alto) e cambia la password: la nuova verrà mostrata qui.
              </p>
            )}
          </dd>
        </div>
      </dl>

      <Button type="button" variant="ghost" className="mt-4 text-sm" onClick={() => void refreshProfile()}>
        Aggiorna dati
      </Button>
    </div>
  )
}
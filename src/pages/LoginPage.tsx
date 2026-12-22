import { Navigate, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { DevologyLogo } from '../components/brand/DevologyLogo'
import { Button } from '../components/ui/Button'
import { Input } from '../components/ui/Input'
import { FullPageSpinner } from '../components/ui/Spinner'
import { ThemeToggle } from '../components/ui/ThemeToggle'
import { useProfile } from '../hooks/useProfile'
import { registerAccount } from '../lib/api'
import { consumeAuthNotice } from '../lib/format'
import { validateEmail, validateFullName, validatePassword, errorMessage } from '../lib/validators'
import type { UserRole } from '../types'
import { useState, type FormEvent } from 'react'

type Step = 'choose' | 'login' | 'register' | 'sent'

const roleTitle: Record<UserRole, string> = {
  admin: 'Amministratore',
  collaboratore: 'Collaboratore',
}

export function LoginPage() {
  const navigate = useNavigate()
  const { profile, loading } = useProfile()
  const { login } = useAuth()
  const [step, setStep] = useState<Step>('choose')
  const [role, setRole] = useState<UserRole>('collaboratore')
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState<string | null>(() => consumeAuthNotice())
  const [submitting, setSubmitting] = useState(false)

  if (loading) return <FullPageSpinner />
  if (profile?.role === 'admin') return <Navigate to="/dashboard" replace />
  if (profile?.role === 'collaboratore') return <Navigate to="/le-mie-aziende" replace />

  const pickRole = (next: UserRole) => {
    setRole(next)
    setError(null)
    setStep('login')
  }

  const backToChoice = () => {
    setStep('choose')
    setError(null)
    setPassword('')
    setConfirmPassword('')
  }

  const submitLogin = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)
    const emailError = validateEmail(email)
    const passwordError = validatePassword(password)
    if (emailError || passwordError) {
      setError(emailError ?? passwordError)
      return
    }
    setSubmitting(true)
    try {
      await login(email, password, role)
      navigate(role === 'admin' ? '/dashboard' : '/le-mie-aziende', { replace: true })
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setSubmitting(false)
    }
  }

  const submitRegister = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)
    const nameError = validateFullName(fullName)
    const emailError = validateEmail(email)
    const passwordError = validatePassword(password)
    if (nameError || emailError || passwordError) {
      setError(nameError ?? emailError ?? passwordError)
      return
    }
    if (password !== confirmPassword) {
      setError('Le due password non coincidono')
      return
    }
    setSubmitting(true)
    try {
      await registerAccount({
        full_name: fullName.trim(),
        email: email.trim().toLowerCase(),
        password,
        role,
      })
      setPassword('')
      setConfirmPassword('')
      setStep('sent')
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setSubmitting(false)
    }
  }

  const heading =
    step === 'choose'
      ? 'Come vuoi entrare?'
      : step === 'sent'
        ? 'Richiesta inviata'
        : step === 'register'
          ? `Registrati come ${roleTitle[role].toLowerCase()}`
          : `Entra come ${roleTitle[role].toLowerCase()}`

  return (
    <div className="login-shell flex min-h-screen flex-col items-center justify-center px-4 py-8 pb-[max(2rem,env(safe-area-inset-bottom))] pt-[max(2rem,env(safe-area-inset-top))]">
      <div className="absolute right-4 top-[max(1rem,env(safe-area-inset-top))] z-10 sm:right-6">
        <ThemeToggle compact className="min-h-10 w-10 px-0" />
      </div>

      <div className="page-enter relative z-10 flex w-full max-w-md flex-col items-center">
        <DevologyLogo hero showWordmark markClassName="h-[4.75rem] w-[4.75rem] sm:h-[5.25rem] sm:w-[5.25rem]" />
        <p className="mt-3 max-w-sm text-center text-[15px] leading-relaxed text-muted">
          Scegli la porta. Se non hai un account, registrati: un amministratore deve accettarti.
        </p>

        <div className="card-surface mt-8 flex w-full flex-col gap-3 p-6 sm:p-8">
          <h1 className="text-lg font-semibold tracking-tight text-ink">{heading}</h1>

          {error ? (
            <p className="rounded-xl bg-danger-bg px-3 py-2.5 text-[15px] text-danger-fg" role="alert">
              {error}
            </p>
          ) : null}

          {step === 'choose' ? (
            <>
              <Button className="w-full" onClick={() => pickRole('admin')}>
                Amministratore
              </Button>
              <Button variant="secondary" className="w-full" onClick={() => pickRole('collaboratore')}>
                Collaboratore
              </Button>
            </>
          ) : null}

          {step === 'login' ? (
            <form className="space-y-4" onSubmit={(event) => void submitLogin(event)} noValidate>
              <Input
                label="Email"
                type="email"
                autoComplete="username"
                value={email}
                autoFocus
                onChange={(event) => setEmail(event.target.value)}
              />
              <Input
                label="Password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
              <Button type="submit" className="w-full" loading={submitting}>
                Accedi
              </Button>
              <Button
                type="button"
                variant="secondary"
                className="w-full"
                onClick={() => {
                  setError(null)
                  setStep('register')
                }}
              >
                Non hai un account? Registrati
              </Button>
              <Button type="button" variant="ghost" className="w-full" onClick={backToChoice}>
                Indietro
              </Button>
            </form>
          ) : null}

          {step === 'register' ? (
            <form className="space-y-4" onSubmit={(event) => void submitRegister(event)} noValidate>
              <Input
                label="Nome e cognome"
                autoComplete="name"
                value={fullName}
                autoFocus
                onChange={(event) => setFullName(event.target.value)}
              />
              <Input
                label="Email"
                type="email"
                autoComplete="username"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
              <Input
                label="Password"
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
              <Input
                label="Ripeti password"
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
              />
              <Button type="submit" className="w-full" loading={submitting}>
                Invia richiesta
              </Button>
              <Button type="button" variant="ghost" className="w-full" onClick={() => setStep('login')}>
                Ho già un account
              </Button>
            </form>
          ) : null}

          {step === 'sent' ? (
            <div className="space-y-4">
              <p className="text-[15px] leading-relaxed text-muted">
                La richiesta per <span className="font-medium text-ink">{email}</span> come{' '}
                {roleTitle[role].toLowerCase()} è in attesa. Potrai entrare solo dopo che un
                amministratore l’accetta dalla sezione Collaboratori.
              </p>
              <Button className="w-full" onClick={() => setStep('login')}>
                Vai al login
              </Button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  )
}

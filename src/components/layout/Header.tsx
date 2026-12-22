import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../../auth/AuthProvider'
import { useProfile } from '../../hooks/useProfile'
import { roleLabel } from '../../lib/labels'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { ThemeToggle } from '../ui/ThemeToggle'
import { DevologyLogo } from '../brand/DevologyLogo'
import { initialsFrom } from '../../lib/initials'
import { usePageTitleValue } from './PageTitleContext'
import { ProfileSheet } from '../profile/ProfileSheet'
import { NoticeBell } from './NoticeBell'
import { useSector } from '../../lib/sector'

export function Header() {
  const { profile } = useProfile()
  const { logout } = useAuth()
  const { settori, activeId, setActiveId, showSelector } = useSector()
  const title = usePageTitleValue()
  const [menuOpen, setMenuOpen] = useState(false)
  const [profileOpen, setProfileOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!menuOpen) return
    const onPointer = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false)
    }
    document.addEventListener('mousedown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [menuOpen])

  if (!profile) return null

  const displayName = profile.full_name || profile.email
  const initials = initialsFrom(displayName)
  const choices = settori.filter((item) => item.attivo)

  const openProfile = () => {
    setMenuOpen(false)
    setProfileOpen(true)
  }

  const signOut = () => {
    setMenuOpen(false)
    void logout()
  }

  return (
    <>
      <div className="sticky top-0 z-20 pt-[env(safe-area-inset-top)]">
        <header className="border-b border-line/90 glass-panel">
        <div className="relative flex h-14 w-full min-w-0 items-center px-4 md:h-16 md:px-8">
          <div className="flex w-full items-center md:hidden">
            <div className="w-11 shrink-0">
              <DevologyLogo showWordmark={false} markClassName="h-8 w-8" />
            </div>
            <h1 className="min-w-0 flex-1 truncate text-center text-[15px] font-semibold tracking-tight text-ink">
              {title}
            </h1>
            <div className="relative flex w-auto shrink-0 items-center gap-1.5" ref={menuRef}>
              {showSelector ? (
                <select
                  aria-label="Settore"
                  value={activeId ?? ''}
                  onChange={(event) => setActiveId(event.target.value)}
                  className="h-11 max-w-[7.5rem] rounded-xl border border-line border-l-[3px] border-l-[var(--gc-sector-color)] bg-surface px-2 text-xs font-semibold text-ink"
                >
                  {choices.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.nome}
                    </option>
                  ))}
                </select>
              ) : null}
              {profile.role === 'admin' ? <NoticeBell /> : null}
              <ThemeToggle compact className="min-h-11 min-w-11 px-0" />
              <button
                type="button"
                onClick={() => setMenuOpen((open) => !open)}
                className="flex h-11 w-11 items-center justify-center rounded-full bg-ink text-xs font-bold text-surface shadow-sm transition-transform duration-150 active:scale-[0.98]"
                aria-label="Menu account"
                aria-expanded={menuOpen}
              >
                {initials}
              </button>
              {menuOpen ? (
                <div className="absolute right-0 top-12 z-30 w-56 overflow-hidden rounded-2xl border border-line bg-surface py-1 shadow-card animate-[fade-in_150ms_ease-out]">
                  <div className="border-b border-line px-3 py-2.5">
                    <p className="truncate text-sm font-medium text-ink">{displayName}</p>
                    <p className="mt-0.5 text-xs text-muted">{roleLabel(profile.role)}</p>
                  </div>
                  <button
                    type="button"
                    className="flex min-h-11 w-full items-center px-3 text-left text-[15px] text-ink hover:bg-canvas"
                    onClick={openProfile}
                  >
                    Profilo
                  </button>
                  <button
                    type="button"
                    className="flex min-h-11 w-full items-center px-3 text-left text-[15px] text-ink hover:bg-canvas"
                    onClick={signOut}
                  >
                    Esci
                  </button>
                </div>
              ) : null}
            </div>
          </div>

          <div className="hidden w-full items-center justify-end gap-3 md:flex">
            {showSelector ? (
              <label className="flex min-w-0 items-center gap-2 text-sm text-muted">
                <span className="shrink-0">Settore</span>
                <select
                  value={activeId ?? ''}
                  onChange={(event) => setActiveId(event.target.value)}
                  className="h-10 max-w-[14rem] rounded-xl border border-line border-l-[3px] border-l-[var(--gc-sector-color)] bg-surface px-3 text-sm font-semibold text-ink"
                >
                  {choices.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.nome}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            {profile.role === 'admin' ? <NoticeBell /> : null}
            <ThemeToggle compact className="min-h-10 w-10 px-0" />
            <button
              type="button"
              onClick={openProfile}
              className="flex min-w-0 items-center gap-2 rounded-xl px-2 py-1.5 text-right transition-colors hover:bg-canvas"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-ink">{displayName}</p>
              </div>
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-ink text-xs font-bold text-surface">
                {initials}
              </span>
            </button>
            <Badge variant={profile.role === 'admin' ? 'info' : 'neutral'}>{roleLabel(profile.role)}</Badge>
            <Button variant="secondary" className="shrink-0" onClick={signOut}>
              Esci
            </Button>
          </div>
        </div>
      </header>
      </div>
      <ProfileSheet open={profileOpen} profile={profile} onClose={() => setProfileOpen(false)} />
    </>
  )
}

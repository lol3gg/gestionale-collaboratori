import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { useAuth } from '../auth/AuthProvider'
import { useProfile } from '../hooks/useProfile'
import { useTheme } from '../theme/ThemeProvider'
import { getSupabase } from './supabase'
import { sectorAccentHex, sectorScale } from './sectorColor'

export type Settore = {
  id: string
  slug: string
  nome: string
  colore: string
  attivo: boolean
  ordine: number
}

type SectorContextValue = {
  settori: Settore[]
  active: Settore | null
  activeId: string | null
  showSelector: boolean
  ready: boolean
  setActiveId: (id: string) => void
  reload: () => Promise<void>
}

const SectorContext = createContext<SectorContextValue | null>(null)

let currentSettoreId: string | null = null

export function readActiveSettoreId(): string {
  if (!currentSettoreId) throw new Error('Seleziona un settore')
  return currentSettoreId
}

export function keepSameSector<T>(settoreId: string) {
  return (previous: T | undefined, previousQuery: { queryKey: readonly unknown[] } | undefined) => {
    if (!previous || previousQuery?.queryKey[1] !== settoreId) return undefined
    return previous
  }
}

function storageKey(userId: string): string {
  return `gc-settore:${userId}`
}

function paint(settore: Settore | null, dark: boolean) {
  const root = document.documentElement
  const accent = settore ? sectorAccentHex(settore.slug, settore.colore) : '#a3a3a3'
  const scale = sectorScale(accent, dark)
  for (const [key, value] of Object.entries(scale)) {
    root.style.setProperty(key, value)
  }
  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.setAttribute('content', dark ? '#0a0a0a' : '#fafafa')
}

function isSettore(value: unknown): value is Settore {
  if (!value || typeof value !== 'object') return false
  const row = value as Record<string, unknown>
  return (
    typeof row.id === 'string' &&
    typeof row.slug === 'string' &&
    typeof row.nome === 'string' &&
    typeof row.colore === 'string' &&
    typeof row.attivo === 'boolean' &&
    typeof row.ordine === 'number'
  )
}

export function SectorProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth()
  const userId = session?.user?.id ?? null
  const { profile } = useProfile()
  const { theme } = useTheme()
  const [settori, setSettori] = useState<Settore[]>([])
  const [activeId, setActiveIdState] = useState<string | null>(null)
  const [ready, setReady] = useState(false)

  const reload = useCallback(async () => {
    if (!userId || !profile) {
      currentSettoreId = null
      setSettori([])
      setActiveIdState(null)
      setReady(false)
      return
    }
    const { data, error } = await getSupabase()
      .from('settori')
      .select('id, slug, nome, colore, attivo, ordine')
      .order('ordine', { ascending: true })
    if (error) {
      currentSettoreId = null
      setSettori([])
      setActiveIdState(null)
      setReady(true)
      return
    }
    const rows = (data ?? []).filter(isSettore)
    setSettori(rows)
    const usable = rows.filter((row) => row.attivo)
    let choices = usable
    if (profile.role !== 'admin') {
      const { data: links } = await getSupabase()
        .from('collaboratore_settori')
        .select('settore_id')
        .eq('user_id', userId)
      const allowed = new Set((links ?? []).map((row) => row.settore_id))
      choices = usable.filter((row) => allowed.has(row.id))
    }
    let stored: string | null = null
    try {
      stored = localStorage.getItem(storageKey(userId))
    } catch {
      stored = null
    }
    const next =
      (stored && choices.some((row) => row.id === stored) ? stored : null) ??
      choices[0]?.id ??
      null
    currentSettoreId = next
    setActiveIdState(next)
    setReady(true)
  }, [profile, userId])

  useEffect(() => {
    if (!userId) return
    try {
      const stored = localStorage.getItem(storageKey(userId))
      if (stored) {
        currentSettoreId = stored
        setActiveIdState((previous) => previous ?? stored)
      }
    } catch {
      /* ignore */
    }
  }, [userId])

  useEffect(() => {
    void reload()
  }, [reload])

  const setActiveId = useCallback(
    (id: string) => {
      if (!userId) return
      if (!settori.some((row) => row.id === id && row.attivo)) return
      currentSettoreId = id
      setActiveIdState(id)
      try {
        localStorage.setItem(storageKey(userId), id)
      } catch {
        /* ignore */
      }
    },
    [settori, userId],
  )

  const active = settori.find((row) => row.id === activeId) ?? null
  const selectable = settori.filter((row) => row.attivo)
  const showSelector = profile?.role === 'admin' || selectable.length > 1

  useEffect(() => {
    paint(active, theme === 'dark')
  }, [active, theme])

  const value = useMemo<SectorContextValue>(
    () => ({
      settori,
      active,
      activeId,
      showSelector,
      ready,
      setActiveId,
      reload,
    }),
    [active, activeId, ready, reload, setActiveId, settori, showSelector],
  )

  return <SectorContext.Provider value={value}>{children}</SectorContext.Provider>
}

export function useSector(): SectorContextValue {
  const value = useContext(SectorContext)
  if (!value) throw new Error('Settore non disponibile')
  return value
}

export function useActiveSettoreId(): string | null {
  return useSector().activeId
}

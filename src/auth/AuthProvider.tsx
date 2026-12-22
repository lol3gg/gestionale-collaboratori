import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import type { Session } from '@supabase/supabase-js'
import { useQueryClient } from '@tanstack/react-query'
import { parseProfile } from '../lib/guards'
import { rememberAuthNotice } from '../lib/format'
import { getSupabase, isSupabaseConfigured } from '../lib/supabase'
import { accountBlockMessage, readAccountStatus } from '../lib/accountAccess'
import { mapAuthError } from '../lib/validators'
import { writeViewAsRole } from '../lib/viewAs'
import type { Profile, UserRole } from '../types'

type AuthContextValue = {
  session: Session | null
  profile: Profile | null
  loading: boolean
  login: (email: string, password: string, expectedRole: UserRole) => Promise<void>
  logout: () => Promise<void>
  refreshProfile: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

async function fetchProfile(userId: string): Promise<Profile | null> {
  const { data, error } = await getSupabase()
    .from('profiles')
    .select('id, full_name, email, role, active, approval_status, daily_goal, created_at')
    .eq('id', userId)
    .maybeSingle()
  if (error) throw error
  return parseProfile(data)
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const [session, setSession] = useState<Session | null>(null)
  const [realProfile, setRealProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured)

  const applySession = useCallback(async (next: Session | null) => {
    setSession(next)
    if (!next?.user) {
      setRealProfile(null)
      writeViewAsRole(null)
      return
    }
    try {
      const loaded = await fetchProfile(next.user.id)
      if (!loaded || !loaded.active || loaded.approval_status !== 'approved') {
        const status = await readAccountStatus()
        rememberAuthNotice(accountBlockMessage(status))
        await getSupabase().auth.signOut()
        setSession(null)
        setRealProfile(null)
        return
      }
      setRealProfile(loaded)
      writeViewAsRole(null)
    } catch {
      rememberAuthNotice('Impossibile caricare il profilo. Riprova.')
      await getSupabase().auth.signOut()
      setSession(null)
      setRealProfile(null)
    }
  }, [])

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setLoading(false)
      return
    }

    let active = true

    void (async () => {
      const { data } = await getSupabase().auth.getSession()
      if (!active) return
      await applySession(data.session)
      if (active) setLoading(false)
    })()

    const { data: sub } = getSupabase().auth.onAuthStateChange((_event, next) => {
      void applySession(next).finally(() => {
        if (active) setLoading(false)
      })
    })

    return () => {
      active = false
      sub.subscription.unsubscribe()
    }
  }, [applySession])

  useEffect(() => {
    const userId = session?.user?.id
    if (!userId || !isSupabaseConfigured) return

    let stopped = false
    const kickIfBlocked = async () => {
      if (stopped) return
      const { data, error } = await getSupabase().rpc('my_account_status')
      if (stopped || error || typeof data !== 'string' || data === 'active') return
      const status =
        data === 'pending' || data === 'rejected' || data === 'disabled' || data === 'missing'
          ? data
          : 'missing'
      rememberAuthNotice(accountBlockMessage(status))
      queryClient.clear()
      await getSupabase().auth.signOut()
      if (stopped) return
      setSession(null)
      setRealProfile(null)
      writeViewAsRole(null)
    }

    const timer = window.setInterval(() => {
      void kickIfBlocked()
    }, 30_000)
    const onVisible = () => {
      if (document.visibilityState === 'visible') void kickIfBlocked()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)

    const channel = getSupabase()
      .channel(`account-${userId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'profiles', filter: `id=eq.${userId}` },
        () => {
          void kickIfBlocked()
        },
      )
      .subscribe()

    return () => {
      stopped = true
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onVisible)
      void getSupabase().removeChannel(channel)
    }
  }, [queryClient, session?.user?.id])

  const login = useCallback(async (email: string, password: string, expectedRole: UserRole) => {
    const client = getSupabase()
    const { data, error } = await client.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    })
    if (error) throw new Error(mapAuthError(error.message))
    if (!data.session) throw new Error('Accesso non riuscito')

    const status = await readAccountStatus()
    if (status !== 'active') {
      await client.auth.signOut()
      throw new Error(accountBlockMessage(status))
    }

    const loaded = await fetchProfile(data.session.user.id)
    if (!loaded || loaded.role !== expectedRole) {
      await client.auth.signOut()
      throw new Error(
        expectedRole === 'admin'
          ? 'Questo account non è un amministratore. Entra dalla porta Collaboratore.'
          : 'Questo account non è un collaboratore. Entra dalla porta Amministratore.',
      )
    }
  }, [])

  const logout = useCallback(async () => {
    if (isSupabaseConfigured) await getSupabase().auth.signOut()
    setSession(null)
    setRealProfile(null)
    writeViewAsRole(null)
    queryClient.clear()
  }, [queryClient])

  const refreshProfile = useCallback(async () => {
    if (!session?.user) {
      setRealProfile(null)
      return
    }
    await applySession(session)
  }, [applySession, session])

  const profile = realProfile

  const value = useMemo(
    () => ({
      session,
      profile,
      loading,
      login,
      logout,
      refreshProfile,
    }),
    [session, profile, loading, login, logout, refreshProfile],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth deve essere usato dentro AuthProvider')
  return ctx
}

import { useEffect } from 'react'
import { announceAppEntry } from '../lib/notices'
import { isSupabaseConfigured } from '../lib/supabase'
import type { Profile } from '../types'

/** Avvisa l'amministratore quando un collaboratore apre il gestionale. */
export function useAnnouncePresence(profile: Profile | null) {
  useEffect(() => {
    if (!profile || !isSupabaseConfigured) return
    if (profile.role !== 'collaboratore' || !profile.active) return
    void announceAppEntry()
  }, [profile])
}

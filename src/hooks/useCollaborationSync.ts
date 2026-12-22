import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { queryKeys } from '../lib/api'
import { getSupabase, isSupabaseConfigured } from '../lib/supabase'
import type { Profile } from '../types'

/**
 * Mantiene allineati pool aziende e calendario tra collaboratori:
 * quando uno prende un'azienda o prenota uno slot, gli altri refresheno subito.
 */
export function useCollaborationSync(profile: Profile | null) {
  const queryClient = useQueryClient()

  useEffect(() => {
    if (!profile || !isSupabaseConfigured) return

    const client = getSupabase()
    let timer: ReturnType<typeof setTimeout> | null = null

    const bump = () => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => {
        void queryClient.invalidateQueries({ queryKey: ['call-queue'], refetchType: 'active' })
        void queryClient.invalidateQueries({ queryKey: ['companies'], refetchType: 'active' })
        void queryClient.invalidateQueries({ queryKey: ['company'], refetchType: 'active' })
        void queryClient.invalidateQueries({ queryKey: ['dashboard'], refetchType: 'active' })
        void queryClient.invalidateQueries({ queryKey: ['explanation-bookings'], refetchType: 'active' })
        void queryClient.invalidateQueries({ queryKey: queryKeys.extraSlots, refetchType: 'active' })
        void queryClient.invalidateQueries({ queryKey: queryKeys.blockedSlots, refetchType: 'active' })
      }, 1800)
    }

    const channel = client
      .channel(`collab-sync:${profile.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'companies' }, bump)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'company_notes' }, bump)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'explanation_bookings' }, bump)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'explanation_blocked_slots' }, bump)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'explanation_extra_slots' }, bump)
      .subscribe()

    return () => {
      if (timer) clearTimeout(timer)
      void client.removeChannel(channel)
    }
  }, [profile, queryClient])
}

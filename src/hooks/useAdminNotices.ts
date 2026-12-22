import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { useToast } from '../components/ui/Toast'
import { queryKeys } from '../lib/api'
import {
  listAdminNotices,
  markAdminNoticesRead,
  readNoticeCursor,
  writeNoticeCursor,
  type AdminNotice,
} from '../lib/notices'
import { getSupabase, isSupabaseConfigured } from '../lib/supabase'
import type { Profile } from '../types'

function showSystemNotice(notice: AdminNotice) {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return
  if (document.visibilityState === 'visible') return
  const popup = new Notification(notice.title, { body: notice.body, tag: notice.id })
  popup.onclick = () => {
    window.focus()
    popup.close()
  }
}

/** Tiene i messaggi aggiornati e li mostra appena arrivano. Solo per l'amministratore. */
export function useAdminNotices(profile: Profile | null) {
  const toast = useToast()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const toasted = useRef(new Set<string>())
  const ready = useRef(false)
  const isAdmin = profile?.role === 'admin' && profile.active

  const query = useQuery({
    queryKey: queryKeys.notices,
    queryFn: listAdminNotices,
    enabled: Boolean(isAdmin && isSupabaseConfigured),
  })

  useEffect(() => {
    if (!isAdmin || !isSupabaseConfigured) return
    const client = getSupabase()
    const channel = client
      .channel(`admin-notices:${profile.id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'admin_notices' }, () => {
        void queryClient.invalidateQueries({ queryKey: queryKeys.notices })
      })
      .subscribe()
    return () => {
      void client.removeChannel(channel)
    }
  }, [isAdmin, profile?.id, queryClient])

  useEffect(() => {
    if (!isAdmin || !query.data) return
    const cursor = readNoticeCursor()
    const fresh = query.data.filter(
      (notice) => !notice.read_at && !toasted.current.has(notice.id) && (!cursor || notice.created_at > cursor),
    )
    if (!ready.current) {
      ready.current = true
      fresh.slice(0, 3).forEach((notice) => {
        toasted.current.add(notice.id)
        toast.info(notice.body)
        showSystemNotice(notice)
      })
      writeNoticeCursor(new Date().toISOString())
      return
    }
    if (fresh.length === 0) return
    fresh.forEach((notice) => {
      toasted.current.add(notice.id)
      toast.info(notice.body, {
        label: 'Apri',
        onClick: () => {
          void markAdminNoticesRead(notice.id).finally(() => {
            void queryClient.invalidateQueries({ queryKey: queryKeys.notices })
          })
          navigate(notice.href)
        },
      })
      showSystemNotice(notice)
    })
    writeNoticeCursor(new Date().toISOString())
  }, [isAdmin, navigate, query.data, queryClient, toast])
}

import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Bell } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { queryKeys } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import { listAdminNotices, markAdminNoticesRead, type AdminNotice } from '../../lib/notices'
import { isSupabaseConfigured } from '../../lib/supabase'

export function NoticeBell() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const panelRef = useRef<HTMLDivElement>(null)

  const query = useQuery({
    queryKey: queryKeys.notices,
    queryFn: listAdminNotices,
    enabled: isSupabaseConfigured,
  })

  const notices = query.data ?? []
  const unread = notices.filter((notice) => !notice.read_at).length

  useEffect(() => {
    if (!open) return
    const onPointer = (event: MouseEvent) => {
      if (!panelRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const openNotice = (notice: AdminNotice) => {
    setOpen(false)
    if (!notice.read_at) {
      void markAdminNoticesRead(notice.id).finally(() => {
        void queryClient.invalidateQueries({ queryKey: queryKeys.notices })
      })
    }
    navigate(notice.href)
  }

  const markAll = () => {
    void markAdminNoticesRead().finally(() => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.notices })
    })
  }

  const askSystemNotices = () => {
    if (typeof Notification === 'undefined' || Notification.permission !== 'default') return
    void Notification.requestPermission()
  }

  return (
    <div className="relative" ref={panelRef}>
      <button
        type="button"
        className="relative flex h-11 w-11 items-center justify-center rounded-xl text-ink hover:bg-canvas md:h-10 md:w-10"
        aria-label={unread > 0 ? `Messaggi, ${unread} da leggere` : 'Messaggi'}
        aria-expanded={open}
        onClick={() => {
          setOpen((current) => !current)
          askSystemNotices()
        }}
      >
        <Bell className="h-5 w-5" />
        {unread > 0 ? (
          <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary-600 px-1 text-[10px] font-bold text-white">
            {unread > 9 ? '9+' : unread}
          </span>
        ) : null}
      </button>
      {open ? (
        <div className="absolute right-0 top-12 z-30 w-[min(26rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-line bg-surface shadow-card animate-[fade-in_150ms_ease-out]">
          <div className="flex items-center justify-between gap-3 border-b border-line px-3 py-2.5">
            <p className="text-sm font-semibold text-ink">Messaggi</p>
            {unread > 0 ? (
              <button type="button" className="text-xs font-semibold text-primary-700 hover:underline" onClick={markAll}>
                Segna letti
              </button>
            ) : null}
          </div>
          {notices.length === 0 ? (
            <p className="px-3 py-4 text-sm text-muted">Nessun messaggio.</p>
          ) : (
            <ul className="max-h-96 overflow-y-auto">
              {notices.map((notice) => (
                <li key={notice.id}>
                  <button
                    type="button"
                    className="flex w-full flex-col gap-0.5 px-3 py-3 text-left hover:bg-canvas"
                    onClick={() => openNotice(notice)}
                  >
                    <span className="flex items-center gap-2">
                      {!notice.read_at ? <span className="h-2 w-2 shrink-0 rounded-full bg-primary-600" /> : null}
                      <span className="text-sm font-semibold text-ink">{notice.title}</span>
                    </span>
                    <span className="whitespace-pre-line text-sm text-muted">{notice.body}</span>
                    <span className="text-xs text-muted">{formatDateTime(notice.created_at)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  )
}

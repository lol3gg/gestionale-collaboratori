import { getSupabase } from './supabase'

export type AdminNoticeKind = 'signup' | 'call' | 'presence' | 'digest' | 'move'

export type AdminNotice = {
  id: string
  kind: AdminNoticeKind
  title: string
  body: string
  href: string
  read_at: string | null
  created_at: string
}

const NOTICE_CURSOR_KEY = 'gc_notice_cursor'

export function readNoticeCursor(): string | null {
  return sessionStorage.getItem(NOTICE_CURSOR_KEY)
}

export function writeNoticeCursor(iso: string): void {
  sessionStorage.setItem(NOTICE_CURSOR_KEY, iso)
}

export async function listAdminNotices(): Promise<AdminNotice[]> {
  const { data, error } = await getSupabase()
    .from('admin_notices')
    .select('id, kind, title, body, href, read_at, created_at')
    .order('created_at', { ascending: false })
    .limit(40)
  if (error) throw new Error('Impossibile caricare i messaggi')
  return (data ?? []).map((row) => ({
    id: row.id,
    kind: row.kind,
    title: row.title,
    body: row.body,
    href: row.href,
    read_at: row.read_at,
    created_at: row.created_at,
  }))
}

export async function markAdminNoticesRead(id?: string): Promise<void> {
  const { error } = await getSupabase().rpc('mark_admin_notices_read', { p_id: id ?? null })
  if (error) throw new Error('Impossibile segnare il messaggio come letto')
}

export async function announceAppEntry(): Promise<void> {
  const { error } = await getSupabase().rpc('announce_app_entry')
  if (error) return
}

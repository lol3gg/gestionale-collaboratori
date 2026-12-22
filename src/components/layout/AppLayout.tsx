import { Outlet } from 'react-router-dom'
import { CallbackReminder } from '../calls/CallbackReminder'
import { useAdminNotices } from '../../hooks/useAdminNotices'
import { useAnnouncePresence } from '../../hooks/useAnnouncePresence'
import { useCollaborationSync } from '../../hooks/useCollaborationSync'
import { useProfile } from '../../hooks/useProfile'
import { BottomNav } from './BottomNav'
import { Header } from './Header'
import { PageTitleProvider } from './PageTitleContext'
import { Sidebar } from './Sidebar'

export function AppLayout() {
  const { profile } = useProfile()
  useCollaborationSync(profile)
  useAnnouncePresence(profile)
  useAdminNotices(profile)

  return (
    <PageTitleProvider>
      <div className="min-h-screen">
        <Sidebar />
        <div className="md:pl-64">
          <Header />
          <main className="page-enter w-full min-w-0 py-5 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pb-[calc(5rem+env(safe-area-inset-bottom))] md:px-8 md:py-8 md:pb-8">
            <Outlet />
          </main>
        </div>
        <BottomNav />
        <CallbackReminder />
      </div>
    </PageTitleProvider>
  )
}

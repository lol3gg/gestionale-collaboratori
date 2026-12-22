import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { App } from './App'
import { AuthProvider } from './auth/AuthProvider'
import { ToastProvider } from './components/ui/Toast'
import { SectorProvider } from './lib/sector'
import { ThemeProvider } from './theme/ThemeProvider'
import './index.css'

/** Bump when manifest/icon query (?v=) changes so installed PWAs pick up new assets. */
const ASSET_VERSION = '6'

try {
  const assetKey = 'gc-assets-v'
  const previous = localStorage.getItem(assetKey)
  if (previous && previous !== ASSET_VERSION) {
    localStorage.setItem(assetKey, ASSET_VERSION)
    const installed =
      window.matchMedia('(display-mode: standalone)').matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true
    if (installed) window.location.reload()
  } else if (!previous) {
    localStorage.setItem(assetKey, ASSET_VERSION)
  }
} catch {
  /* ignore */
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
})

const root = document.getElementById('root')
if (!root) throw new Error('Elemento root mancante')

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <ToastProvider>
          <AuthProvider>
            <SectorProvider>
              <BrowserRouter>
                <App />
              </BrowserRouter>
            </SectorProvider>
          </AuthProvider>
        </ToastProvider>
      </ThemeProvider>
    </QueryClientProvider>
  </StrictMode>,
)

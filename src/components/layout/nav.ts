import {
  BarChart3,
  Building2,
  Calendar,
  ClipboardList,
  LayoutDashboard,
  Search,
  Settings,
  Table2,
  Users,
  type LucideIcon,
} from 'lucide-react'

export type NavItem = {
  to: string
  label: string
  /** Etichetta corta per la bottom bar mobile. */
  shortLabel?: string
  icon: LucideIcon
  /** Mostra il contatore richiami (scaduti + oggi) sull’icona. */
  badge?: 'callbacks'
}

export const adminNav: NavItem[] = [
  { to: '/dashboard', label: 'Dashboard', shortLabel: 'Home', icon: LayoutDashboard },
  { to: '/statistiche', label: 'Statistiche', shortLabel: 'Dati', icon: BarChart3 },
  { to: '/tutte-le-aziende', label: 'Tutte le aziende', shortLabel: 'Tutte', icon: Building2 },
  {
    to: '/le-mie-aziende',
    label: 'Le mie aziende',
    shortLabel: 'Mie',
    icon: ClipboardList,
    badge: 'callbacks',
  },
  { to: '/calendario', label: 'Calendario', shortLabel: 'Call', icon: Calendar },
  { to: '/aziende', label: 'Anagrafica', shortLabel: 'Anagr.', icon: Table2 },
  { to: '/ricerca', label: 'Ricerca', icon: Search },
  { to: '/collaboratori', label: 'Collaboratori', shortLabel: 'Team', icon: Users },
  { to: '/impostazioni', label: 'Impostazioni', shortLabel: 'Settaggi', icon: Settings },
]

export const collaboratorNav: NavItem[] = [
  { to: '/dashboard', label: 'Dashboard', shortLabel: 'Home', icon: LayoutDashboard },
  { to: '/statistiche', label: 'Statistiche', shortLabel: 'Dati', icon: BarChart3 },
  { to: '/calendario', label: 'Calendario', shortLabel: 'Call', icon: Calendar },
  { to: '/tutte-le-aziende', label: 'Tutte le aziende', shortLabel: 'Tutte', icon: Building2 },
  {
    to: '/le-mie-aziende',
    label: 'Le mie aziende',
    shortLabel: 'Mie',
    icon: ClipboardList,
    badge: 'callbacks',
  },
  { to: '/impostazioni', label: 'Impostazioni', shortLabel: 'Account', icon: Settings },
]

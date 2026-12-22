import type { CompanyStatus } from '../types'
import type { BadgeVariant } from '../components/ui/Badge'

/** Un significato = un colore (allineato ai token CSS). */
export const statusBadgeVariant: Record<CompanyStatus, BadgeVariant> = {
  da_chiamare: 'quiet',
  non_risponde: 'warning',
  da_richiamare: 'violet',
  accettato: 'success',
  pagato: 'info',
  rifiutato: 'danger',
  numero_errato: 'quiet',
}

export const statusAccentVar: Record<CompanyStatus, string> = {
  da_chiamare: 'var(--color-quiet-dot)',
  non_risponde: 'var(--color-warning-dot)',
  da_richiamare: 'var(--color-violet-dot)',
  accettato: 'var(--color-success-dot)',
  pagato: 'var(--color-primary-600)',
  rifiutato: 'var(--color-danger-dot)',
  numero_errato: 'var(--color-quiet-dot)',
}

export const statusEdgeClass: Record<CompanyStatus, string> = {
  da_chiamare: 'status-edge status-edge-quiet',
  non_risponde: 'status-edge status-edge-warning',
  da_richiamare: 'status-edge status-edge-violet',
  accettato: 'status-edge status-edge-success',
  pagato: 'status-edge status-edge-info',
  rifiutato: 'status-edge status-edge-danger',
  numero_errato: 'status-edge status-edge-quiet',
}

/** Pulsanti esito: pieni soft (tinta chiara + testo colorato). */
export function outcomeButtonClass(outcome: CompanyStatus | 'da_richiamare'): string {
  const base =
    '!min-h-12 !border !px-3 !text-sm !font-semibold !shadow-sm hover:!brightness-[0.98] active:scale-[0.98]'
  switch (outcome) {
    case 'accettato':
      return `${base} !border-success-dot/25 !bg-success-bg !text-success-fg`
    case 'pagato':
      return `${base} !border-primary-300 !bg-primary-50 !text-primary-800`
    case 'rifiutato':
      return `${base} !border-danger-dot/25 !bg-danger-bg !text-danger-fg`
    case 'da_richiamare':
      return `${base} !border-violet-dot/25 !bg-violet-bg !text-violet-fg`
    case 'non_risponde':
      return `${base} !border-warning-dot/25 !bg-warning-bg !text-warning-fg`
    default:
      return `${base} !border-quiet-dot/30 !bg-quiet-bg !text-quiet-fg`
  }
}

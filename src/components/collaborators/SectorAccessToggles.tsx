import { sectorAccentHex } from '../../lib/sectorColor'
import type { Settore } from '../../lib/sector'

type Props = {
  settori: Settore[]
  selected: string[]
  onChange: (ids: string[]) => void
  disabled?: boolean
  saving?: boolean
  compact?: boolean
}

export function SectorAccessToggles({
  settori,
  selected,
  onChange,
  disabled = false,
  saving = false,
  compact = false,
}: Props) {
  const choices = settori.filter((item) => item.attivo)
  if (choices.length === 0) {
    return <span className="text-xs text-muted">Nessun settore attivo</span>
  }

  const toggle = (settoreId: string) => {
    const on = selected.includes(settoreId)
    const next = on ? selected.filter((id) => id !== settoreId) : [...selected, settoreId]
    onChange(next)
  }

  return (
    <div className={`flex flex-wrap ${compact ? 'gap-1' : 'gap-1.5'}`}>
      {choices.map((item) => {
        const on = selected.includes(item.id)
        const accent = sectorAccentHex(item.slug, item.colore)
        return (
          <button
            key={item.id}
            type="button"
            disabled={disabled || saving}
            aria-pressed={on}
            title={on ? `Rimuovi accesso a ${item.nome}` : `Abilita accesso a ${item.nome}`}
            onClick={() => toggle(item.id)}
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold transition disabled:opacity-50 ${
              on
                ? 'border-transparent text-white shadow-sm'
                : 'border-line bg-surface text-muted hover:border-ink/20 hover:text-ink'
            } ${compact ? 'px-2 py-0.5 text-[11px]' : ''}`}
            style={on ? { backgroundColor: accent } : undefined}
          >
            <span
              className={`h-1.5 w-1.5 shrink-0 rounded-full ${on ? 'bg-white/90' : ''}`}
              style={on ? undefined : { backgroundColor: accent }}
              aria-hidden
            />
            {item.nome}
          </button>
        )
      })}
    </div>
  )
}
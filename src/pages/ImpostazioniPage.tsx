import { useEffect, useState } from 'react'
import { AccountAccessCard } from '../components/settings/AccountAccessCard'
import { PageHeader } from '../components/layout/PageHeader'
import { Button } from '../components/ui/Button'
import { controlClassName } from '../components/ui/Input'
import { Spinner } from '../components/ui/Spinner'
import { useProfile } from '../hooks/useProfile'
import { getPlacesSearchKeywords, setPlacesSearchKeywords } from '../lib/api'
import { useSector, type Settore } from '../lib/sector'
import { getSupabase } from '../lib/supabase'
import { errorMessage } from '../lib/validators'

function slugFromName(nome: string): string {
  return nome
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

function SectorAdmin() {
  const { settori, reload } = useSector()
  const [nome, setNome] = useState('')
  const [colore, setColore] = useState('#D97B3D')
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const saveRow = async (row: Settore, patch: Partial<Pick<Settore, 'nome' | 'colore' | 'attivo'>>) => {
    setBusy(true)
    setMessage(null)
    const { error } = await getSupabase().from('settori').update(patch).eq('id', row.id)
    setBusy(false)
    if (error) {
      setMessage(error.message)
      return
    }
    await reload()
  }

  const create = async () => {
    const slug = slugFromName(nome)
    if (!slug || !/^#[0-9A-Fa-f]{6}$/.test(colore)) {
      setMessage('Nome e colore non validi.')
      return
    }
    setBusy(true)
    setMessage(null)
    const { data, error } = await getSupabase()
      .from('settori')
      .insert({
        slug,
        nome: nome.trim(),
        colore: colore.toUpperCase(),
        attivo: true,
        ordine: settori.length,
      })
      .select('id')
      .single()
    if (error || !data) {
      setBusy(false)
      setMessage(error?.message ?? 'Impossibile creare il settore')
      return
    }
    const keywordError = await getSupabase()
      .from('settore_keywords')
      .insert({ settore_id: data.id, keywords: [] })
    setBusy(false)
    if (keywordError.error) {
      setMessage(keywordError.error.message)
      return
    }
    setNome('')
    await reload()
    setMessage('Settore creato.')
  }

  return (
    <div className="rounded-2xl border border-line bg-surface p-5 shadow-card">
      <h2 className="text-sm font-semibold text-ink">Settori</h2>
      <p className="mt-1 text-xs text-muted">Nome, colore e stato. Un settore nuovo non richiede modifiche al codice.</p>
      <ul className="mt-4 space-y-3">
        {settori.map((row) => (
          <li key={row.id} className="flex flex-wrap items-center gap-2">
            <input
              aria-label={`Colore ${row.nome}`}
              type="color"
              value={row.colore}
              onChange={(event) => void saveRow(row, { colore: event.target.value.toUpperCase() })}
              className="h-11 w-14 cursor-pointer rounded-lg border border-line bg-canvas"
            />
            <input
              className={controlClassName}
              defaultValue={row.nome}
              aria-label={`Nome ${row.nome}`}
              onBlur={(event) => {
                const next = event.target.value.trim()
                if (next && next !== row.nome) void saveRow(row, { nome: next })
              }}
            />
            <label className="flex min-h-11 items-center gap-2 text-sm text-ink">
              <input
                type="checkbox"
                checked={row.attivo}
                onChange={(event) => void saveRow(row, { attivo: event.target.checked })}
              />
              Attivo
            </label>
          </li>
        ))}
      </ul>
      <div className="mt-4 flex flex-wrap gap-2">
        <input
          className={controlClassName}
          placeholder="Nuovo settore"
          value={nome}
          onChange={(event) => setNome(event.target.value)}
        />
        <input
          aria-label="Colore del nuovo settore"
          type="color"
          value={colore}
          onChange={(event) => setColore(event.target.value)}
          className="h-11 w-14 cursor-pointer rounded-lg border border-line bg-canvas"
        />
        <Button type="button" variant="secondary" onClick={() => void create()} loading={busy}>
          Crea settore
        </Button>
      </div>
      {message ? <p className="mt-2 text-sm text-muted">{message}</p> : null}
    </div>
  )
}

export function ImpostazioniPage() {
  const { profile, loading } = useProfile()
  const { active, activeId } = useSector()
  const [keywords, setKeywords] = useState<string[]>([])
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [saveMsg, setSaveMsg] = useState<string | null>(null)

  const isAdmin = profile?.role === 'admin'

  useEffect(() => {
    if (!isAdmin || !activeId) return
    let cancelled = false
    setLoadError(null)
    getPlacesSearchKeywords()
      .then((list) => {
        if (!cancelled) setKeywords(list)
      })
      .catch((err) => {
        if (!cancelled) setLoadError(errorMessage(err))
      })
    return () => {
      cancelled = true
    }
  }, [activeId, isAdmin])

  const addKeyword = () => {
    const value = draft.trim()
    if (!value) return
    if (keywords.some((k) => k.toLowerCase() === value.toLowerCase())) {
      setDraft('')
      return
    }
    setKeywords((prev) => [...prev, value])
    setDraft('')
    setSaveMsg(null)
  }

  const removeKeyword = (kw: string) => {
    setKeywords((prev) => prev.filter((k) => k !== kw))
    setSaveMsg(null)
  }

  const save = async () => {
    setBusy(true)
    setSaveMsg(null)
    try {
      const saved = await setPlacesSearchKeywords(keywords)
      setKeywords(saved)
      setSaveMsg('Parole chiave salvate.')
    } catch (err) {
      setSaveMsg(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  if (loading || !profile) {
    return (
      <section>
        <PageHeader title="Impostazioni" />
        <div className="flex justify-center py-24">
          <Spinner className="h-8 w-8 text-primary-600" />
        </div>
      </section>
    )
  }

  return (
    <section>
      <PageHeader
        title="Impostazioni"
        description={
          isAdmin
            ? 'Il tuo accesso e, come amministratore, configurazione ricerca e settori.'
            : 'Consulta email e password con cui accedi all’app.'
        }
      />

      <div className="mx-auto max-w-xl space-y-4">
        <AccountAccessCard profile={profile} />

        {isAdmin ? (
        <div className="rounded-2xl border border-line bg-surface p-5 shadow-card">
          <h2 className="text-sm font-semibold text-ink">
            Parole chiave · {active?.nome ?? 'settore'}
          </h2>
          <p className="mt-1 text-xs text-muted">
            Ogni cella geografica viene cercata con tutte le parole chiave; i risultati si uniscono
            per google_place_id.
          </p>

          {loadError ? <p className="mt-3 text-sm text-danger-fg">{loadError}</p> : null}

          <ul className="mt-4 flex flex-wrap gap-2">
            {keywords.map((kw) => (
              <li key={kw}>
                <button
                  type="button"
                  onClick={() => removeKeyword(kw)}
                  className="rounded-lg border border-line bg-canvas px-2.5 py-1.5 text-sm text-ink hover:border-danger-400 hover:text-danger-fg"
                  title="Rimuovi"
                >
                  {kw} ×
                </button>
              </li>
            ))}
          </ul>

          <div className="mt-3 flex gap-2">
            <input
              className={controlClassName}
              placeholder="Nuova parola chiave…"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  addKeyword()
                }
              }}
            />
            <Button type="button" variant="secondary" onClick={addKeyword}>
              Aggiungi
            </Button>
          </div>

          <div className="mt-4 flex items-center gap-3">
            <Button type="button" onClick={save} loading={busy}>
              Salva
            </Button>
            {saveMsg ? <p className="text-sm text-muted">{saveMsg}</p> : null}
          </div>
        </div>
        ) : null}
        {isAdmin ? <SectorAdmin /> : null}
      </div>
    </section>
  )
}

import { afterEach, describe, expect, it, vi } from 'vitest'
import { scheduleDebouncedUpdate } from '../src/hooks/useDebouncedValue'
import { COLLABORATOR_CALL_TABS, visibleTabCounts } from '../src/lib/calls'
import { displayAuthorName } from '../src/lib/mapCompany'

describe('conteggi schede', () => {
  it('conta solo le schede visibili e usa il totale della scheda aperta', () => {
    const visible = COLLABORATOR_CALL_TABS.map((tab) => tab.id)
    const counts = visibleTabCounts(
      visible,
      'da_chiamare',
      { da_richiamare: 4, mie: 99 },
      12,
    )
    expect(counts.da_chiamare).toBe(12)
    expect(counts.da_richiamare).toBe(4)
    expect(counts.mie).toBe(0)
    expect(visible.includes('mie')).toBe(false)
  })
})

describe('nome autore nota', () => {
  const people = [{ id: 'a', full_name: 'Alex' }]

  it('usa il nome dell’elenco quando il profilo incorporato non c’è', () => {
    expect(displayAuthorName('a', '—', people)).toBe('Alex')
  })

  it('tiene il nome incorporato se l’elenco non ha quella persona', () => {
    expect(displayAuthorName('b', 'Nicola', people)).toBe('Nicola')
  })
})

describe('debounce ricerca', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('pubblica il valore dopo 300ms e ignora il timer annullato', () => {
    vi.useFakeTimers()
    let published = 'a'
    const cancelFirst = scheduleDebouncedUpdate(300, 'ab', (value) => {
      published = value
    })
    cancelFirst()
    scheduleDebouncedUpdate(300, 'abc', (value) => {
      published = value
    })
    vi.advanceTimersByTime(299)
    expect(published).toBe('a')
    vi.advanceTimersByTime(1)
    expect(published).toBe('abc')
  })
})
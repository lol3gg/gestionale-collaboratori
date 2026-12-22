import { describe, expect, it } from 'vitest'
import { mergeSearchResultPages, nextSearchResultsOffset } from '../src/lib/searchResults'

describe('mergeSearchResultPages', () => {
  it('tiene la copia più recente se lo stesso risultato è stato ricaricato', () => {
    const merged = mergeSearchResultPages([
      { rows: [{ id: 'a', discarded: false }], total: 2 },
      { rows: [{ id: 'b', discarded: false }, { id: 'a', discarded: true }], total: 2 },
    ])
    expect(merged.rows).toEqual([
      { id: 'a', discarded: true },
      { id: 'b', discarded: false },
    ])
    expect(merged.total).toBe(2)
  })

  it('con nessuna pagina restituisce una lista vuota', () => {
    expect(mergeSearchResultPages([])).toEqual({ rows: [], total: 0 })
  })
})

describe('nextSearchResultsOffset', () => {
  it('chiede la pagina dopo quelle già caricate', () => {
    expect(nextSearchResultsOffset([{ rows: Array(50).fill({ id: 'x' }), total: 120 }])).toBe(50)
  })

  it('si ferma quando le righe caricate coprono il totale', () => {
    expect(
      nextSearchResultsOffset([
        { rows: Array(50).fill({ id: 'x' }), total: 60 },
        { rows: Array(10).fill({ id: 'y' }), total: 60 },
      ]),
    ).toBeUndefined()
  })

  it('si ferma se l’ultima pagina è vuota', () => {
    expect(nextSearchResultsOffset([{ rows: [], total: 10 }])).toBeUndefined()
  })
})

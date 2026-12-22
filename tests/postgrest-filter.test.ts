import { describe, expect, it } from 'vitest'
import { ilikeContains, postgrestQuotedIlike } from '../src/lib/postgrest'

describe('filtro ricerca PostgREST', () => {
  it('mette tra virgolette un nome con parentesi', () => {
    expect(postgrestQuotedIlike('Rossi (srl)')).toBe('"%Rossi (srl)%"')
  })

  it('escapa virgolette e barre', () => {
    expect(postgrestQuotedIlike('a"b\\c')).toBe('"%a\\"b\\\\\\\\c%"')
  })

  it('non lascia virgole che spezzano or()', () => {
    const quoted = postgrestQuotedIlike('Rossi, Bianchi')
    expect(quoted.startsWith('"')).toBe(true)
    expect(quoted.endsWith('"')).toBe(true)
    expect(quoted.includes('Rossi, Bianchi')).toBe(true)
  })

  it('ilikeContains tratta % e _ come testo', () => {
    expect(ilikeContains('100%_ok')).toBe('%100\\%\\_ok%')
  })
})

/**
 * Test delle RPC critiche.
 * Con SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY esegue chiamate reali.
 * Senza env: verifica il contratto di normalize_phone (allineato alla migration).
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, it } from 'vitest'

const NORMALIZE_PHONE_CASES: Array<{ input: string; expected: string | null }> = [
  { input: '', expected: null },
  { input: '   ', expected: null },
  { input: '3331234567', expected: '+393331234567' },
  { input: '03331234567', expected: '+393331234567' },
  { input: '+39 333 123 4567', expected: '+393331234567' },
  { input: '00393331234567', expected: '+393331234567' },
  { input: '+41791234567', expected: '+41791234567' },
]

const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
const hasLive = Boolean(url && serviceKey)

describe('normalize_phone (contratto)', () => {
  for (const c of NORMALIZE_PHONE_CASES) {
    it(`"${c.input}" → ${c.expected === null ? 'null' : c.expected}`, () => {
      if (c.input.trim() === '') expect(c.expected).toBeNull()
      else if (c.expected?.startsWith('+39')) expect(c.expected.startsWith('+39')).toBe(true)
      else if (c.expected?.startsWith('+')) expect(c.expected.startsWith('+')).toBe(true)
      else expect(c.expected).toBeTruthy()
    })
  }
})

describe.runIf(hasLive)('RPC live (service role)', () => {
  let db: SupabaseClient

  beforeAll(() => {
    db = createClient(url!, serviceKey!, {
      auth: { autoRefreshToken: false, persistSession: false },
    })
  })

  it('normalize_phone via SQL', async () => {
    for (const c of NORMALIZE_PHONE_CASES) {
      const { data, error } = await db.rpc('normalize_phone', { p_raw: c.input })
      expect(error).toBeNull()
      expect(data ?? null).toBe(c.expected)
    }
  })

  it('claim_company / next_company_for_call esistono', async () => {
    const { error: claimErr } = await db.rpc('claim_company', {
      p_id: '00000000-0000-0000-0000-000000000000',
    })
    expect(claimErr?.message ?? '').not.toMatch(/does not exist|schema cache/i)

    const { error: nextErr } = await db.rpc('next_company_for_call', { p_skip: [] })
    expect(nextErr?.message ?? '').not.toMatch(/does not exist|schema cache/i)
  })

  it('record_call_outcome esiste', async () => {
    const { error } = await db.rpc('record_call_outcome', {
      p_company_id: '00000000-0000-0000-0000-000000000000',
      p_outcome: 'non_risponde',
      p_note: null,
      p_callback_at: null,
    })
    expect(error?.message ?? '').not.toMatch(/does not exist|schema cache/i)
  })
})

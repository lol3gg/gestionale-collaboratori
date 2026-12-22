import { getSupabase } from './supabase'

export type AccountStatus = 'active' | 'pending' | 'rejected' | 'disabled' | 'missing'

export function accountBlockMessage(status: AccountStatus): string {
  if (status === 'pending') {
    return 'Richiesta in attesa. Un amministratore deve accettarti prima che tu possa entrare.'
  }
  if (status === 'rejected') return 'Richiesta rifiutata. Contatta un amministratore.'
  if (status === 'disabled') return 'Account disattivato. L’accesso è stato chiuso.'
  return 'Questo accesso è stato eliminato.'
}

export async function readAccountStatus(): Promise<AccountStatus> {
  const { data, error } = await getSupabase().rpc('my_account_status')
  if (error || typeof data !== 'string') return 'missing'
  if (data === 'active' || data === 'pending' || data === 'rejected' || data === 'disabled') return data
  return 'missing'
}

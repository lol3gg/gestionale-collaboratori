import { createClient } from 'npm:@supabase/supabase-js@2'

const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function json(body: { ok?: boolean; error?: string }, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'Metodo non consentito' }, 405)

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    if (!supabaseUrl || !serviceKey) return json({ error: 'Configurazione del server incompleta' }, 500)

    let payload: unknown
    try {
      payload = await req.json()
    } catch {
      return json({ error: 'Richiesta non valida' }, 400)
    }
    if (!isRecord(payload)) return json({ error: 'Richiesta non valida' }, 400)
    if ('settore_id' in payload || 'settore_ids' in payload) {
      return json({ error: 'Il settore lo assegna un amministratore' }, 400)
    }

    const fullName = typeof payload.full_name === 'string' ? payload.full_name.trim() : ''
    const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : ''
    const password = typeof payload.password === 'string' ? payload.password : ''
    const role = payload.role === 'admin' ? 'admin' : payload.role === 'collaboratore' ? 'collaboratore' : null

    if (fullName.length < 2 || fullName.length > 120) return json({ error: 'Inserisci il nome completo' }, 400)
    if (!emailPattern.test(email) || email.length > 254) return json({ error: 'Inserisci un indirizzo email valido' }, 400)
    if (password.length < 6 || password.length > 72) {
      return json({ error: 'La password deve avere almeno 6 caratteri' }, 400)
    }
    if (!role) return json({ error: 'Scegli se vuoi entrare come amministratore o collaboratore' }, 400)

    const adminClient = createClient(supabaseUrl, serviceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    })

    const windowStart = new Date(Date.now() - 60 * 60 * 1000).toISOString()
    const { count, error: rateError } = await adminClient
      .from('profiles')
      .select('id', { count: 'exact', head: true })
      .gte('created_at', windowStart)
    if (rateError) {
      console.error('register-account: controllo frequenza non disponibile')
      return json({ error: 'Registrazione momentaneamente non disponibile. Riprova.' }, 503)
    }
    if ((count ?? 0) >= 8) {
      return json({ error: 'Troppe registrazioni in poco tempo. Riprova più tardi.' }, 429)
    }

    const { data: created, error: createError } = await adminClient.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName, role },
    })
    if (createError || !created.user) {
      const message = createError?.message?.toLowerCase() ?? ''
      if (message.includes('already') || message.includes('registered') || message.includes('exists')) {
        return json({ error: 'Esiste già un account con questa email. Prova ad accedere.' }, 409)
      }
      console.error('register-account: creazione utente fallita')
      return json({ error: 'Impossibile registrare l’account' }, 400)
    }

    const { error: profileError } = await adminClient.from('profiles').upsert({
      id: created.user.id,
      full_name: fullName,
      email,
      role,
      active: false,
      approval_status: 'pending',
    })
    if (profileError) {
      console.error('register-account: profilo in attesa non salvato')
      await adminClient.auth.admin.deleteUser(created.user.id)
      return json({ error: 'Impossibile registrare la richiesta' }, 500)
    }

    const { error: passwordStoreError } = await adminClient.rpc('save_login_password', {
      p_user_id: created.user.id,
      p_password: password,
    })
    if (passwordStoreError) {
      console.error('register-account: salvataggio password consultabile fallito')
    }

    return json({ ok: true })
  } catch {
    console.error('register-account: errore imprevisto')
    return json({ error: 'Errore imprevisto. Riprova.' }, 500)
  }
})

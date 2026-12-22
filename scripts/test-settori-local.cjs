const { execSync } = require('node:child_process')

function statusEnv() {
  const raw = execSync('npx supabase status -o env', { encoding: 'utf8' })
  const env = {}
  for (const line of raw.split(/\r?\n/)) {
    const idx = line.indexOf('=')
    if (idx === -1) continue
    const key = line.slice(0, idx)
    let value = line.slice(idx + 1).trim()
    if (value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1)
    env[key] = value
  }
  return env
}

async function jsonFetch(url, options) {
  const response = await fetch(url, options)
  const text = await response.text()
  let body = null
  try {
    body = text ? JSON.parse(text) : null
  } catch {
    body = text
  }
  return { status: response.status, body }
}

function authHeaders(key, token) {
  return {
    apikey: key,
    Authorization: `Bearer ${token ?? key}`,
    'Content-Type': 'application/json',
  }
}

async function main() {
  const env = statusEnv()
  const url = env.API_URL
  const anon = env.ANON_KEY
  const service = env.SERVICE_ROLE_KEY
  const results = []
  const pass = (name, ok, detail) => results.push({ name, ok, detail })

  const settori = await jsonFetch(`${url}/rest/v1/settori?select=id,slug&order=ordine`, {
    headers: authHeaders(service),
  })
  const edilizia = (settori.body ?? []).find((row) => row.slug === 'edilizia')
  const estetica = (settori.body ?? []).find((row) => row.slug === 'centri-estetici')
  pass('settori seed', Boolean(edilizia && estetica), `${(settori.body ?? []).length} settori`)

  async function makeUser(email, role) {
    const created = await jsonFetch(`${url}/auth/v1/admin/users`, {
      method: 'POST',
      headers: authHeaders(service),
      body: JSON.stringify({ email, password: 'Testlocale1', email_confirm: true }),
    })
    const id = created.body?.id ?? created.body?.user?.id
    if (!id) return { id: null, token: null, error: JSON.stringify(created.body).slice(0, 180) }
    await jsonFetch(`${url}/rest/v1/profiles`, {
      method: 'POST',
      headers: { ...authHeaders(service), Prefer: 'resolution=merge-duplicates' },
      body: JSON.stringify({
        id,
        full_name: email,
        email,
        role,
        active: true,
        approval_status: 'approved',
      }),
    })
    const login = await jsonFetch(`${url}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: authHeaders(anon),
      body: JSON.stringify({ email, password: 'Testlocale1' }),
    })
    return { id, token: login.body?.access_token ?? null, error: login.body?.error_description ?? null }
  }

  const stamp = Date.now()
  const admin = await makeUser(`admin.settori.${stamp}@example.com`, 'admin')
  const collabA = await makeUser(`a.edilizia.${stamp}@example.com`, 'collaboratore')
  const collabB = await makeUser(`b.estetica.${stamp}@example.com`, 'collaboratore')
  pass('jwt utenti', Boolean(admin.token && collabA.token && collabB.token), admin.error || collabA.error || collabB.error || 'ok')

  if (collabA.id && edilizia) {
    await jsonFetch(`${url}/rest/v1/collaboratore_settori`, {
      method: 'POST',
      headers: authHeaders(service),
      body: JSON.stringify({ user_id: collabA.id, settore_id: edilizia.id }),
    })
  }
  if (collabB.id && estetica) {
    await jsonFetch(`${url}/rest/v1/collaboratore_settori`, {
      method: 'POST',
      headers: authHeaders(service),
      body: JSON.stringify({ user_id: collabB.id, settore_id: estetica.id }),
    })
  }

  const company = async (name, settoreId, phone) => {
    const row = await jsonFetch(`${url}/rest/v1/companies`, {
      method: 'POST',
      headers: { ...authHeaders(service), Prefer: 'return=representation' },
      body: JSON.stringify({
        name,
        phone,
        status: 'da_chiamare',
        settore_id: settoreId,
        city: 'Ancona',
        province: 'AN',
        region: 'Marche',
      }),
    })
    return Array.isArray(row.body) ? row.body[0] : row.body
  }

  const edile = await company(`Edile ${stamp}`, edilizia.id, `+39333${String(stamp).slice(-7)}`)
  const beauty = await company(`Estetica ${stamp}`, estetica.id, `+39333${String(stamp).slice(-7)}`)
  pass('stesso telefono due settori', Boolean(edile?.id && beauty?.id), edile?.id && beauty?.id ? 'due righe' : JSON.stringify(edile).slice(0, 160))

  const sameAgain = await company(`Edile doppia ${stamp}`, edilizia.id, `+39333${String(stamp).slice(-7)}`)
  pass('telefono unico nel settore', !sameAgain?.id, sameAgain?.code || sameAgain?.message || 'rifiutato')

  async function readCompany(token, id) {
    return jsonFetch(`${url}/rest/v1/companies?id=eq.${id}&select=id,name`, {
      headers: authHeaders(anon, token),
    })
  }

  const aReadsBeauty = await readCompany(collabA.token, beauty.id)
  const bReadsEdile = await readCompany(collabB.token, edile.id)
  const aReadsEdile = await readCompany(collabA.token, edile.id)
  const adminReadsBeauty = await readCompany(admin.token, beauty.id)
  pass('A non legge estetica', Array.isArray(aReadsBeauty.body) && aReadsBeauty.body.length === 0, `righe ${aReadsBeauty.body?.length}`)
  pass('B non legge edilizia', Array.isArray(bReadsEdile.body) && bReadsEdile.body.length === 0, `righe ${bReadsEdile.body?.length}`)
  pass('A legge edilizia', Array.isArray(aReadsEdile.body) && aReadsEdile.body.length === 1, `righe ${aReadsEdile.body?.length}`)
  pass('admin legge estetica', Array.isArray(adminReadsBeauty.body) && adminReadsBeauty.body.length === 1, `righe ${adminReadsBeauty.body?.length}`)

  await jsonFetch(`${url}/rest/v1/companies?id=eq.${edile.id}`, {
    method: 'PATCH',
    headers: authHeaders(service),
    body: JSON.stringify({ assigned_to: collabA.id }),
  })
  const aUpdates = await jsonFetch(`${url}/rest/v1/companies?id=eq.${edile.id}`, {
    method: 'PATCH',
    headers: { ...authHeaders(anon, collabA.token), Prefer: 'return=representation' },
    body: JSON.stringify({ settore_id: estetica.id }),
  })
  const after = await jsonFetch(`${url}/rest/v1/companies?id=eq.${edile.id}&select=settore_id`, {
    headers: authHeaders(service),
  })
  const stillEdilizia = Array.isArray(after.body) && after.body[0]?.settore_id === edilizia.id
  pass('A non cambia settore', stillEdilizia, `status ${aUpdates.status}`)

  const aInsertsBridge = await jsonFetch(`${url}/rest/v1/collaboratore_settori`, {
    method: 'POST',
    headers: authHeaders(anon, collabA.token),
    body: JSON.stringify({ user_id: collabA.id, settore_id: estetica.id }),
  })
  pass('A non modifica ponte', aInsertsBridge.status >= 400, `status ${aInsertsBridge.status}`)

  const aInsertsSettore = await jsonFetch(`${url}/rest/v1/settori`, {
    method: 'POST',
    headers: authHeaders(anon, collabA.token),
    body: JSON.stringify({ slug: `x-${stamp}`, nome: 'X', colore: '#112233' }),
  })
  pass('A non modifica settori', aInsertsSettore.status >= 400, `status ${aInsertsSettore.status}`)

  const start = new Date(Date.now() + (40 + (stamp % 80)) * 24 * 60 * 60 * 1000)
  const end = new Date(start.getTime() + 45 * 60 * 1000)
  const later = new Date(end.getTime())
  const laterEnd = new Date(later.getTime() + 45 * 60 * 1000)
  const overlapStart = new Date(start.getTime() + 15 * 60 * 1000)
  const overlapEnd = new Date(overlapStart.getTime() + 45 * 60 * 1000)

  const booking = async (companyId, userId, from, to) =>
    jsonFetch(`${url}/rest/v1/explanation_bookings`, {
      method: 'POST',
      headers: { ...authHeaders(service), Prefer: 'return=representation' },
      body: JSON.stringify({
        company_id: companyId,
        user_id: userId,
        starts_at: from.toISOString(),
        ends_at: to.toISOString(),
        whatsapp_phone: '+393331112233',
      }),
    })

  const first = await booking(edile.id, admin.id, start, end)
  const clash = await booking(beauty.id, admin.id, overlapStart, overlapEnd)
  const adjacent = await booking(beauty.id, admin.id, later, laterEnd)
  const errText = (row) => (typeof row.body?.message === 'string' ? row.body.message : typeof row.body?.code === 'string' ? row.body.code : '')
  pass('sovrapposizione rifiutata', clash.status >= 400 && first.status < 300, errText(clash) || `status ${clash.status}`)
  pass('adiacente consentita', adjacent.status < 300, errText(adjacent) || `status ${adjacent.status}`)

  const raceStart = new Date(start.getTime() + 3 * 60 * 60 * 1000)
  const raceEnd = new Date(raceStart.getTime() + 45 * 60 * 1000)
  const [raceA, raceB] = await Promise.all([
    booking(edile.id, admin.id, raceStart, raceEnd),
    booking(beauty.id, admin.id, raceStart, raceEnd),
  ])
  const raceWins = [raceA.status, raceB.status].filter((status) => status < 300).length
  pass('insert concorrenti', raceWins === 1, `${raceA.status}/${raceB.status}`)

  const bSeesBooking = await jsonFetch(
    `${url}/rest/v1/explanation_bookings?company_id=eq.${edile.id}&select=id,company_id,whatsapp_phone`,
    { headers: authHeaders(anon, collabB.token) },
  )
  const occupied = await jsonFetch(`${url}/rest/v1/rpc/slot_occupati`, {
    method: 'POST',
    headers: authHeaders(anon, collabB.token),
    body: JSON.stringify({
      p_from: new Date(start.getTime() - 60 * 60 * 1000).toISOString(),
      p_to: new Date(laterEnd.getTime() + 60 * 60 * 1000).toISOString(),
    }),
  })
  const leaked = Array.isArray(occupied.body)
    ? occupied.body.some((row) => 'company_id' in row || 'whatsapp_phone' in row || 'name' in row)
    : true
  pass('B non legge la prenotazione edile', Array.isArray(bSeesBooking.body) && bSeesBooking.body.length === 0, `righe ${bSeesBooking.body?.length}`)
  pass(
    'B vede solo intervalli',
    Array.isArray(occupied.body) && occupied.body.length >= 1 && !leaked,
    `intervalli ${Array.isArray(occupied.body) ? occupied.body.length : occupied.status}`,
  )

  const both = await makeUser(`ab.entrambi.${stamp}@example.com`, 'collaboratore')
  if (both.id) {
    await jsonFetch(`${url}/rest/v1/collaboratore_settori`, {
      method: 'POST',
      headers: authHeaders(service),
      body: JSON.stringify([
        { user_id: both.id, settore_id: edilizia.id },
        { user_id: both.id, settore_id: estetica.id },
      ]),
    })
  }
  const edilePool = await company(`Edile pool ${stamp}`, edilizia.id, `+39340${String(stamp).slice(-7)}`)
  const bothReads = await readCompany(both.token, beauty.id)
  const bothReadsEdile = await readCompany(both.token, edilePool.id)
  pass(
    'due settori vede entrambi',
    bothReads.body?.length === 1 && bothReadsEdile.body?.length === 1,
    `e ${bothReadsEdile.body?.length} b ${bothReads.body?.length}`,
  )

  console.log(JSON.stringify({ firstBooking: first.status, results }, null, 2))
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : 'test fallito')
  process.exit(1)
})

const { execSync } = require('node:child_process')

function statusEnv() {
  const raw = execSync('npx supabase status -o env', { encoding: 'utf8' })
  const env = {}
  for (const line of raw.split(/\r?\n/)) {
    const idx = line.indexOf('=')
    if (idx === -1) continue
    let value = line.slice(idx + 1).trim()
    if (value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1)
    env[line.slice(0, idx)] = value
  }
  return env
}

async function main() {
  const env = statusEnv()
  const headers = (token) => ({
    apikey: token ? env.ANON_KEY : env.SERVICE_ROLE_KEY,
    Authorization: `Bearer ${token ?? env.SERVICE_ROLE_KEY}`,
    'Content-Type': 'application/json',
  })
  const login = await fetch(`${env.API_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: env.ANON_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'a.edilizia.1792242795417@example.com', password: 'Testlocale1' }),
  }).then((response) => response.json())
  const token = login.access_token
  const beauty = await fetch(
    `${env.API_URL}/rest/v1/companies?name=eq.Estetica%201792242795417&select=id,settore_id`,
    { headers: headers() },
  ).then((response) => response.json())
  const companyId = beauty[0].id
  const settoreId = beauty[0].settore_id
  const note = await fetch(`${env.API_URL}/rest/v1/company_notes`, {
    method: 'POST',
    headers: { ...headers(), Prefer: 'return=representation' },
    body: JSON.stringify({ company_id: companyId, body: 'nota test settore', author_id: login.user.id }),
  })
  const noteBody = await note.json()
  const noteId = Array.isArray(noteBody) ? noteBody[0]?.id : noteBody.id
  const asA = await fetch(`${env.API_URL}/rest/v1/company_notes?id=eq.${noteId}&select=id,body`, {
    headers: headers(token),
  })
  const seen = await asA.json()
  const insert = await fetch(`${env.API_URL}/rest/v1/company_notes`, {
    method: 'POST',
    headers: { ...headers(token), Prefer: 'return=minimal' },
    body: JSON.stringify({ company_id: companyId, body: 'non deve entrare', settore_id: settoreId }),
  })
  const insertText = await insert.text()
  const place = `place-${Date.now()}`
  const edilizia = await fetch(`${env.API_URL}/rest/v1/settori?slug=eq.edilizia&select=id`, { headers: headers() }).then((r) => r.json())
  const first = await fetch(`${env.API_URL}/rest/v1/companies`, {
    method: 'POST',
    headers: { ...headers(), Prefer: 'return=minimal' },
    body: JSON.stringify({
      name: `Place ${place}`,
      google_place_id: place,
      settore_id: edilizia[0].id,
      status: 'da_chiamare',
    }),
  })
  const second = await fetch(`${env.API_URL}/rest/v1/companies`, {
    method: 'POST',
    headers: { ...headers(), Prefer: 'return=minimal' },
    body: JSON.stringify({
      name: `Place dup ${place}`,
      google_place_id: place,
      settore_id: edilizia[0].id,
      status: 'da_chiamare',
    }),
  })
  const other = await fetch(`${env.API_URL}/rest/v1/companies`, {
    method: 'POST',
    headers: { ...headers(), Prefer: 'return=minimal' },
    body: JSON.stringify({
      name: `Place other ${place}`,
      google_place_id: place,
      settore_id: settoreId,
      status: 'da_chiamare',
    }),
  })
  console.log(JSON.stringify({
    noteStatus: note.status,
    aSeesNote: Array.isArray(seen) ? seen.length : asA.status,
    aInsertNote: insert.status,
    aInsertDetail: insertText.slice(0, 120),
    samePlaceSameSector: second.status,
    samePlaceOtherSector: other.status,
    firstPlace: first.status,
  }))
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : 'probe fallita')
  process.exit(1)
})

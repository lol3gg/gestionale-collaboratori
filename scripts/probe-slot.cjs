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
  const login = await fetch(`${env.API_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: env.ANON_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'b.estetica.1792242795417@example.com', password: 'Testlocale1' }),
  }).then((response) => response.json())
  const token = login.access_token
  const occupied = await fetch(`${env.API_URL}/rest/v1/rpc/slot_occupati`, {
    method: 'POST',
    headers: {
      apikey: env.ANON_KEY,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ p_from: '2026-10-18T22:00:00.000Z', p_to: '2026-10-25T22:00:00.000Z' }),
  })
  const body = await occupied.json()
  const visible = Array.isArray(body)
    ? body.filter((row) => String(row.starts_at).startsWith('2026-10-20'))
    : body
  console.log(JSON.stringify({ status: occupied.status, count: Array.isArray(body) ? body.length : null, visible }, null, 2))
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : 'probe fallita')
  process.exit(1)
})

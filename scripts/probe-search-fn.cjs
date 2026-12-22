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

async function api(url, key, token, path, body) {
  const response = await fetch(`${url}${path}`, {
    method: 'POST',
    headers: {
      apikey: key,
      Authorization: `Bearer ${token ?? key}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  })
  const text = await response.text()
  let parsed = text
  try {
    parsed = JSON.parse(text)
  } catch {
    parsed = text.slice(0, 180)
  }
  return { status: response.status, body: parsed }
}

async function user(env, email, role) {
  const created = await api(env.API_URL, env.SERVICE_ROLE_KEY, env.SERVICE_ROLE_KEY, '/auth/v1/admin/users', {
    email,
    password: 'Testlocale1',
    email_confirm: true,
  })
  const id = created.body?.id ?? created.body?.user?.id
  await fetch(`${env.API_URL}/rest/v1/profiles?id=eq.${id}`, {
    method: 'PATCH',
    headers: {
      apikey: env.SERVICE_ROLE_KEY,
      Authorization: `Bearer ${env.SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json',
      Prefer: 'return=minimal',
    },
    body: JSON.stringify({ role, active: true, approval_status: 'approved', full_name: email, email }),
  })
  const login = await api(env.API_URL, env.ANON_KEY, env.ANON_KEY, '/auth/v1/token?grant_type=password', {
    email,
    password: 'Testlocale1',
  })
  return { token: login.body?.access_token ?? null, id }
}

async function main() {
  const env = statusEnv()
  const stamp = Date.now()
  const settori = await fetch(`${env.API_URL}/rest/v1/settori?slug=eq.edilizia&select=id`, {
    headers: { apikey: env.SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SERVICE_ROLE_KEY}` },
  }).then((response) => response.json())
  const ediliziaId = settori[0]?.id
  const start = {
    action: 'start',
    regions: ['Marche'],
    keywords: ['impresa edile'],
    max_requests: 10,
    estimated_queries: 1,
    estimated_cost_eur: 0,
    settore_id: ediliziaId,
  }
  const collabEmail = `fn.collab.${stamp}@example.com`
  const collab = await user(env, collabEmail, 'collaboratore')
  const admin = await user(env, `fn.admin.${stamp}@example.com`, 'admin')
  const asCollab = await api(env.API_URL, env.ANON_KEY, collab.token, '/functions/v1/search-companies', start)
  const asAdminBad = await api(env.API_URL, env.ANON_KEY, admin.token, '/functions/v1/search-companies', {
    ...start,
    settore_id: '00000000-0000-4000-8000-000000000099',
  })
  const badKeyword = await api(env.API_URL, env.ANON_KEY, admin.token, '/functions/v1/search-companies', {
    ...start,
    keywords: ['parola-inesistente'],
  })
  const collabAdmin = await api(env.API_URL, env.ANON_KEY, collab.token, '/functions/v1/admin-users', {
    action: 'update',
    user_id: collab.id,
    full_name: 'Collab probe',
    email: collabEmail,
    role: 'collaboratore',
    settore_ids: [ediliziaId],
  })
  const assigned = await api(env.API_URL, env.ANON_KEY, admin.token, '/functions/v1/admin-users', {
    action: 'update',
    user_id: collab.id,
    full_name: 'Collab probe',
    email: collabEmail,
    role: 'collaboratore',
    settore_ids: [ediliziaId],
  })
  const bridge = await fetch(
    `${env.API_URL}/rest/v1/collaboratore_settori?user_id=eq.${collab.id}&select=settore_id`,
    { headers: { apikey: env.SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SERVICE_ROLE_KEY}` } },
  ).then((response) => response.json())
  const signup = await api(env.API_URL, env.ANON_KEY, env.ANON_KEY, '/functions/v1/register-account', {
    full_name: 'Prova Settore',
    email: `fn.signup.${stamp}@example.com`,
    password: 'Testlocale1',
    role: 'collaboratore',
    settore_ids: [ediliziaId],
  })
  console.log(JSON.stringify({
    collab: { status: asCollab.status, error: asCollab.body?.error ?? null },
    adminBadSector: { status: asAdminBad.status, error: asAdminBad.body?.error ?? null },
    signupWithSector: { status: signup.status, error: signup.body?.error ?? null },
    adminAssign: { status: assigned.status, error: assigned.body?.error ?? null, sectors: Array.isArray(bridge) ? bridge.length : 0 },
    badKeyword: { status: badKeyword.status, error: badKeyword.body?.error ?? null },
    collabAdmin: { status: collabAdmin.status, error: collabAdmin.body?.error ?? null },
  }, null, 2))
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : 'probe fallita')
  process.exit(1)
})

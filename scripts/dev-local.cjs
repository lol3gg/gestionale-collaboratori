const { execSync, spawn } = require('node:child_process')

const raw = execSync('npx supabase status -o env', { encoding: 'utf8' })
const env = { ...process.env }
for (const line of raw.split(/\r?\n/)) {
  const idx = line.indexOf('=')
  if (idx === -1) continue
  let value = line.slice(idx + 1).trim()
  if (value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1)
  env[line.slice(0, idx)] = value
}
env.VITE_SUPABASE_URL = env.API_URL
env.VITE_SUPABASE_ANON_KEY = env.ANON_KEY
delete env.SERVICE_ROLE_KEY

const child = spawn('npx', ['vite', '--host', '127.0.0.1', '--port', '5173'], {
  env,
  stdio: 'inherit',
  shell: true,
})
child.on('exit', (code) => process.exit(code ?? 0))

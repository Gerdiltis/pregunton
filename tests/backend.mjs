// Crea un administrador de prueba. Solo funciona contra Supabase local.
import { execFileSync } from 'node:child_process'
import { createClient } from '@supabase/supabase-js'

export async function localBackend() {
  const env = Object.fromEntries(execFileSync('supabase', ['status', '-o', 'env'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    .split('\n').map(l => l.match(/^(\w+)="(.*)"$/)).filter(Boolean).map(m => [m[1], m[2]]))
  const url = env.API_URL, key = env.PUBLISHABLE_KEY ?? env.ANON_KEY
  if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(url)) throw new Error('Se esperaba Supabase local')
  const service = createClient(url, env.SECRET_KEY ?? env.SERVICE_ROLE_KEY, { auth: { persistSession: false } })
  const email = `test-${crypto.randomUUID()}@example.test`, password = crypto.randomUUID()
  const { data, error } = await service.auth.admin.createUser({ email, password, email_confirm: true })
  if (error) throw error
  execFileSync('docker', ['exec', 'supabase_db_pregunton', 'psql', '-U', 'postgres', '-c',
    `insert into public.profiles values ('${data.user.id}', 'admin')`], { stdio: 'ignore' })
  return { url, key, email, password }
}

// Simula una clase: node tests/load.mjs [alumnos]. Usa Supabase local, o el proyecto indicado en
// LOAD_URL, LOAD_KEY y LOAD_ACCESS_TOKEN (sesión de administrador).
import { createClient } from '@supabase/supabase-js'

const N = +(process.argv[2] ?? 150), opts = { auth: { persistSession: false, autoRefreshToken: false } }
const sleep = ms => new Promise(r => setTimeout(r, ms))
let url = process.env.LOAD_URL, key = process.env.LOAD_KEY, host
if (url) host = createClient(url, key, { global: { headers: { Authorization: `Bearer ${process.env.LOAD_ACCESS_TOKEN}` } }, ...opts })
else {
  const b = await (await import('./backend.mjs')).localBackend(); url = b.url; key = b.key
  host = createClient(url, key, opts)
  const { error } = await host.auth.signInWithPassword(b); if (error) throw error
}
const call = async (c, fn, args) => { const { data, error } = await c.rpc(fn, args); if (error) throw new Error(`${fn}: ${error.message}`); return data }

const pid = await call(host, 'create_presentation', { p_name: 'Prueba de carga' })
const students = []
let failed = false
try {
  const q = t => ({ id: crypto.randomUUID(), type: t, question: '¿Carga?', options: ['Sí', 'No'], seconds: 10, points: 1000, correct: t === 'quiz' ? 0 : null })
  await call(host, 'save_presentation', { p_id: pid, p_name: 'Prueba de carga', p_slides: [q('quiz'), q('poll')] })
  const sid = await call(host, 'start_session', { p_presentation: pid })
  const { data: { join_code } } = await host.from('presentations').select('join_code').eq('id', pid).single()

  let t0 = Date.now()
  await Promise.all(Array.from({ length: N }, async (_, i) => {
    await sleep(i * 60) // entradas a lo largo de unos segundos
    const c = createClient(url, key, opts), token = crypto.randomUUID()
    const g = await call(c, 'join_session', { p_code: join_code, p_nickname: `Alumno ${i}`, p_token: token })
    const s = { c, token, got: {}, drops: 0 }; students.push(s)
    await c.realtime.setAuth()
    await new Promise((ok, ko) => {
      const t = setTimeout(() => ko(new Error('sin conexión en tiempo real')), 20000)
      c.channel(`s:${sid}:${g.me.shard}`, { config: { private: true } })
        .on('broadcast', { event: 'state' }, m => { s.got[m.payload.version] ??= { at: Date.now(), state: m.payload } })
        .subscribe(st => { if (st === 'SUBSCRIBED') { clearTimeout(t); ok() } else s.drops++ })
    })
  }))
  console.log(`${N} alumnos conectados en ${Date.now() - t0} ms`)

  let state = await call(host, 'host_state', { p_session: sid })
  for (const type of ['quiz', 'poll']) {
    do {
      const sent = Date.now()
      state = await call(host, 'advance_session', { p_session: sid, p_version: state.version })
      state.offset = Date.parse(state.server_now) - (sent + Date.now()) / 2
      for (let i = 0; i < state.shards; i++) { void host.rpc('push_state', { p_session: sid, p_shard: i }).then(() => {}); await sleep(600) }
    } while (state.phase !== 'question')
    const start = Date.parse(state.starts_at) - state.offset
    await sleep(Math.max(0, start - Date.now()) + 300)
    const ontime = students.filter(s => s.got[state.version]?.at < start).length
    const lead = Math.min(...students.map(s => start - (s.got[state.version]?.at ?? Infinity)))
    const times = []
    const results = await Promise.allSettled(students.map(async (s, i) => {
      await sleep(Math.random() * 4000)
      const t = performance.now()
      await call(s.c, 'submit_answer', { p_token: s.token, p_slide: state.slide.id, p_choice: i % 2 })
      times.push(performance.now() - t)
    }))
    const { answered } = await call(host, 'host_state', { p_session: sid })
    times.sort((a, b) => a - b)
    console.log(`${type}: ${ontime}/${N} avisados antes de empezar (margen mínimo ${Math.round(lead)} ms), ${answered}/${N} respuestas guardadas, p95 ${Math.round(times[Math.floor(times.length * .95)] ?? -1)} ms`)
    const bad = results.find(r => r.status === 'rejected'); if (bad) console.log('  fallo:', bad.reason.message)
    if (ontime < N || answered < N) failed = true
    state = await call(host, 'advance_session', { p_session: sid, p_version: state.version })
  }
  const drops = students.reduce((a, s) => a + s.drops, 0)
  console.log(`Desconexiones: ${drops}`); if (drops) failed = true
} catch (e) { console.error(e.message); failed = true }
finally {
  await host.from('presentations').delete().eq('id', pid)
  await Promise.allSettled(students.map(s => s.c.realtime.disconnect()))
}
console.log(failed ? 'NO SUPERADA' : 'SUPERADA'); process.exit(failed ? 1 : 0)

// Prueba la migración real sobre un Postgres en memoria (sin Docker).
import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { test, before } from 'node:test'
import assert from 'node:assert/strict'

const A = '00000000-0000-0000-0000-00000000000a', B = '00000000-0000-0000-0000-00000000000b'
const C = '00000000-0000-0000-0000-00000000000c'
const uid = () => crypto.randomUUID()
let db, old
const migration = n => readFileSync(new URL(`../supabase/migrations/${n}.sql`, import.meta.url), 'utf8')
const results = sid => val(as('authenticated', A, 'select session_results($1)', [sid]))
const as = async (role, user, sql, args = []) => {
  await db.exec(`reset role; select set_config('test.uid', '${user ?? ''}', false); set role ${role}`)
  try { return (await db.query(sql, args)).rows } finally { await db.exec('reset role') }
}
const guest = (sql, args) => as('anon', null, sql, args)
const val = async p => Object.values((await p)[0])[0]
const quiz = (over = {}) => ({ id: uid(), type: 'quiz', question: '¿2+2?', options: ['3', '4'], seconds: 20, points: 1000, correct: 1, ...over })

async function live(slides) {
  const pid = await val(as('authenticated', A, `select create_presentation('Clase')`))
  await as('authenticated', A, 'select save_presentation($1,$2,$3)', [pid, 'Clase', JSON.stringify(slides)])
  const sid = await val(as('authenticated', A, 'select start_session($1)', [pid]))
  const code = await val(db.query('select join_code from presentations where id=$1', [pid]).then(r => r.rows))
  const next = async () => {
    const v = await val(db.query('select version from sessions where id=$1', [sid]).then(r => r.rows))
    return val(as('authenticated', A, 'select advance_session($1,$2)', [sid, v]))
  }
  const join = async nick => { const t = uid(); await guest('select join_session($1,$2,$3)', [code, nick, t]); return t }
  const begin = () => db.query(`update sessions set starts_at=now()-interval '1 second', ends_at=now()+interval '19 seconds' where id=$1`, [sid])
  return { pid, sid, code, next, join, begin }
}
const state = t => val(guest('select get_state($1)', [t]))
const answer = (t, s, c) => guest('select submit_answer($1,$2,$3)', [t, s, c])

before(async () => {
  db = new PGlite()
  await db.exec(`create role anon; create role authenticated;
    create schema auth; create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
    create schema realtime; create table realtime.messages(extension text, topic text, payload jsonb);
    alter table realtime.messages enable row level security;
    create function realtime.topic() returns text language sql stable as $$select current_setting('test.topic',true)$$;
    create function realtime.send(p jsonb, e text, t text, priv boolean) returns void language sql as $$insert into realtime.messages values('broadcast',t,p)$$;
    grant usage on schema auth, realtime, public to anon, authenticated;
    grant all on realtime.messages to anon, authenticated;`)
  await db.exec(migration('20261231000000_init'))
  await db.exec(`insert into auth.users values('${A}'),('${B}'),('${C}'); insert into profiles values('${A}','admin'),('${B}','creator')`)
  // Una clase anterior a la segunda migración, para comprobar que se conserva.
  const s = quiz(); old = { s, ...await live([s, quiz()]) }
  const t = await old.join('Ana'); await old.next(); await old.begin(); await answer(t, s.id, 1); await old.next()
  await db.exec(migration('20270101000000_results'))
})

test('un invitado no puede leer ninguna tabla ni usar funciones internas', async () => {
  for (const t of ['profiles', 'presentations', 'slides', 'slide_answers', 'sessions', 'participants', 'responses'])
    await assert.rejects(guest(`select * from ${t}`), /permission denied/, t)
  for (const f of [`public_state('${A}')`, `session_scores('${A}')`, `host_state('${A}')`, `create_presentation('x')`, `push_state('${A}',0)`, `session_results('${A}')`, `snapshot_slides('${A}')`])
    await assert.rejects(guest(`select ${f}`), /permission denied/, f)
})
test('un invitado no puede emitir avisos', async () => {
  await assert.rejects(guest(`insert into realtime.messages values('broadcast','s:x','{}')`), /row-level security/)
})
test('una cuenta sin rol no puede crear', async () => {
  await assert.rejects(as('authenticated', C, `select create_presentation('x')`), /not_allowed/)
})
test('un creador no ve, edita, dirige ni borra lo ajeno', async () => {
  const s = quiz(), { pid, sid } = await live([s])
  for (const t of ['presentations', 'slides', 'slide_answers', 'sessions'])
    assert.equal((await as('authenticated', B, `select * from ${t}`)).length, 0, t)
  await assert.rejects(as('authenticated', B, 'select save_presentation($1,$2,$3)', [pid, 'x', '[]']), /not_found/)
  await assert.rejects(as('authenticated', B, 'select advance_session($1,1)', [sid]), /not_allowed/)
  await as('authenticated', B, 'delete from presentations where id=$1', [pid])
  assert.equal((await db.query('select 1 from presentations where id=$1', [pid])).rows.length, 1)
  const own = await val(as('authenticated', B, `select create_presentation('B')`))
  await assert.rejects(as('authenticated', B, 'select save_presentation($1,$2,$3)', [own, 'B', JSON.stringify([{ ...s, question: 'robada' }])]))
})
test('la solución no se filtra hasta cerrar la pregunta', async () => {
  const s = quiz(), l = await live([s]), t = await l.join('Ana')
  await l.next(); await l.begin(); await answer(t, s.id, 1)
  const q = await state(t)
  for (const k of ['correct', 'counts', 'top']) assert.ok(!(k in q.state), k)
  for (const k of ['correct', 'points', 'score', 'rank']) assert.ok(!(k in q.me), k)
  await l.next()
  const r = await state(t)
  assert.equal(r.state.correct, 1); assert.equal(r.me.correct, true)
  assert.ok(r.me.points > 960 && r.me.points <= 980, r.me.points)
  assert.deepEqual(r.state.counts, [0, 1])
})
test('valida plazo, respuesta única, opción y token', async () => {
  const s = quiz(), l = await live([s]), t = await l.join('Ana'), u = await l.join('Luis')
  await assert.rejects(answer(t, s.id, 1), /closed/)
  await l.next(); await assert.rejects(answer(t, s.id, 1), /closed/) // cuenta atrás
  await l.begin()
  await assert.rejects(answer(uid(), s.id, 1), /not_joined/)
  await assert.rejects(answer(t, s.id, 2), /bad_choice/)
  await answer(t, s.id, 0); await assert.rejects(answer(t, s.id, 1), /already_answered/)
  await db.query(`update sessions set ends_at=now()-interval '2 seconds' where id=$1`, [l.sid])
  await assert.rejects(answer(u, s.id, 1), /closed/)
})
test('recorre quiz, clasificación, encuesta y final', async () => {
  const q = quiz(), p = quiz({ type: 'poll', correct: null }), l = await live([q, p]), t = await l.join('Ana')
  assert.equal((await l.next()).phase, 'question'); await l.begin(); await answer(t, q.id, 1)
  assert.equal((await l.next()).phase, 'results')
  assert.equal((await l.next()).top[0].nickname, 'Ana')
  assert.equal((await l.next()).slide.type, 'poll'); await l.begin(); await answer(t, p.id, 0)
  const before = (await l.next()); assert.equal(before.phase, 'results'); assert.equal((await state(t)).me.points, 0)
  assert.equal((await l.next()).phase, 'ended')
  assert.equal((await state(t)).state.phase, 'ended')
})
test('un doble clic avanza un solo paso', async () => {
  const l = await live([quiz()])
  await as('authenticated', A, 'select advance_session($1,1)', [l.sid])
  assert.equal((await val(as('authenticated', A, 'select advance_session($1,1)', [l.sid]))).phase, 'question')
})
test('apodos únicos, reintento sin duplicar, expulsión y reparto en canales', async () => {
  const l = await live([quiz()]), t = await l.join('Ana')
  await assert.rejects(l.join(' ana '), /nickname_taken/)
  await guest('select join_session($1,$2,$3)', [l.code, 'Ana', t])
  const h = await val(as('authenticated', A, 'select host_state($1)', [l.sid]))
  assert.equal(h.participants.length, 1)
  await as('authenticated', A, 'select kick_participant($1)', [h.participants[0].id])
  assert.equal((await state(t)).status, 'kicked')
  await l.join('Ana')
  for (let i = 0; i < 45; i++) await l.join('p' + i)
  assert.equal((await val(as('authenticated', A, 'select host_state($1)', [l.sid]))).shards, 2)
})
test('no se edita con sesión abierta ni se empieza incompleta', async () => {
  const l = await live([quiz()])
  await assert.rejects(as('authenticated', A, 'select save_presentation($1,$2,$3)', [l.pid, 'x', '[]']), /session_open/)
  await assert.rejects(live([quiz({ correct: null })]), /incomplete_slides/)
  await assert.rejects(live([]), /no_slides/)
})
test('borrar la presentación elimina todo en cascada', async () => {
  const s = quiz(), l = await live([s]), t = await l.join('Ana')
  await l.next(); await l.begin(); await answer(t, s.id, 1)
  await as('authenticated', A, 'delete from presentations where id=$1', [l.pid])
  assert.equal((await state(t)).status, 'gone')
  assert.equal((await db.query('select 1 from responses where session_id=$1', [l.sid])).rows.length, 0)
})
test('la migración conserva las sesiones anteriores', async () => {
  const r = await results(old.sid)
  assert.equal(r.slides.length, 1); assert.deepEqual(r.slides[0].counts, [0, 1])
  assert.equal(r.participants[0].hits, 1); assert.equal(r.slides[0].chart, 'bars')
})
test('los resultados no cambian al editar o borrar preguntas', async () => {
  const q = quiz({ chart: 'donut' }), p = quiz({ type: 'poll', correct: null, chart: 'columns' }), l = await live([q, p, quiz()])
  const t = await l.join('Ana'), u = await l.join('Luis'), k = await l.join('Troll')
  assert.equal((await l.next()).slide.chart, 'donut'); await l.begin()
  await answer(t, q.id, 1); await answer(u, q.id, 0); await answer(k, q.id, 0)
  const h = await val(as('authenticated', A, 'select host_state($1)', [l.sid]))
  await as('authenticated', A, 'select kick_participant($1)', [h.participants.find(x => x.nickname === 'Troll').id])
  await l.next(); await l.next(); await l.next(); await l.begin(); await answer(t, p.id, 0)
  const v = await val(db.query('select version from sessions where id=$1', [l.sid]).then(r => r.rows))
  await as('authenticated', A, 'select advance_session($1,$2,true)', [l.sid, v])
  const before = await results(l.sid)
  assert.equal(before.slides.length, 2) // la tercera no llegó a mostrarse
  assert.deepEqual(before.slides.map(s => s.counts), [[1, 1], [1, 0]])
  assert.deepEqual(before.participants.map(x => [x.nickname, x.hits]), [['Ana', 1], ['Luis', 0]])
  assert.equal(before.responses.length, 3); assert.ok(before.responses.every(r => r.seconds >= 1 && r.seconds < 2))
  assert.ok(before.ended_at)
  await as('authenticated', A, 'select save_presentation($1,$2,$3)', [l.pid, 'Clase', JSON.stringify([{ ...q, question: 'Otra', options: ['x', 'y'] }])])
  assert.deepEqual(await results(l.sid), before)
  await assert.rejects(as('authenticated', B, 'select session_results($1)', [l.sid]), /not_allowed/)
  assert.equal((await as('authenticated', B, 'select slides from sessions')).length, 0)
})

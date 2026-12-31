import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { AppError, rpc } from '../lib/supabase'
import { listen, syncClock, useServerNow } from '../lib/realtime'
import { addHistory, getNickname, getToken, setNickname, setToken } from '../lib/guest'
import { LETTERS, type GuestState, type LiveState, type Me } from '../lib/types'
import { Mix } from '../components/pixel'
import { Chart } from '../components/charts'
import { Board, Logo, Question } from '../components/ui'

type Room = { name: string; open: boolean } | null

export default function Join() {
  const { code = '' } = useParams()
  return <JoinCode key={code} code={code} />
}

function JoinCode({ code }: { code: string }) {
  const [room, setRoom] = useState<Room>(), [me, setMe] = useState<Me>(), [state, setState] = useState<LiveState>()
  const [error, setError] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false)
  const [picked, setPicked] = useState<{ slide: string; choice: number }>()
  const version = useRef(0), pending = useRef('')

  const leave = useCallback((why: string) => {
    setToken(code, null); setMe(undefined); setState(undefined); version.current = 0; setNotice(why)
  }, [code])
  const take = useCallback((g: GuestState, sentAt: number) => {
    if (g.status !== 'ok') return leave(g.status === 'kicked' ? 'El profesor te ha sacado de la sesión.' : '')
    syncClock(g.state.server_now, sentAt)
    if (g.state.version < version.current) return
    version.current = g.state.version; setMe(g.me); setState(g.state)
  }, [leave])
  const sync = useCallback(async () => {
    const token = getToken(code), t = Date.now()
    if (token) { const g = await rpc<GuestState>('get_state', { p_token: token }); if (getToken(code) === token) take(g, t) }
  }, [code, take])

  // Red de seguridad: consulta cada 10 s (con desfase) y al volver a la pestaña o recuperar la red.
  const ended = state?.phase === 'ended', joined = !!me
  useEffect(() => {
    let stop = false, timer = 0
    const loop = async () => {
      clearTimeout(timer)
      try {
        if (getToken(code) && !ended) await sync()
        if (!getToken(code) || ended) { const r = await rpc<Room>('find_session', { p_code: code }); if (!stop) setRoom(r) }
        if (!stop) setError('')
      } catch (e) { if (!stop) setError((e as Error).message) }
      if (!stop) { clearTimeout(timer); timer = window.setTimeout(loop, (joined && !ended ? 8000 : 4000) + Math.random() * 4000) }
    }
    const wake = () => { if (!document.hidden) void loop() }
    void loop(); addEventListener('online', wake); document.addEventListener('visibilitychange', wake)
    return () => { stop = true; clearTimeout(timer); removeEventListener('online', wake); document.removeEventListener('visibilitychange', wake) }
  }, [code, joined, ended, sync])

  const session = state?.session_id, shard = me?.shard
  useEffect(() => {
    if (!session || shard === undefined || ended) return
    const quiet = () => void sync().catch(() => {})
    return listen(session, shard, s => {
      if (s.version <= version.current) return
      // La pregunta llega completa en el aviso; el resultado personal hay que pedirlo.
      if (s.phase === 'question') { version.current = s.version; setMe(m => m && { nickname: m.nickname, shard: m.shard, choice: null }); setState(s) }
      else quiet()
    }, quiet)
  }, [session, shard, ended, sync])

  useEffect(() => {
    if (state?.phase !== 'results' || !state.slide || !me) return
    addHistory({ key: `${state.session_id}:${state.slide.id}`, name: state.name, at: new Date().toISOString(), question: state.slide.question,
      answer: me.choice === null ? null : state.slide.options[me.choice], correct: state.slide.type === 'quiz' ? !!me.correct : null, points: me.points ?? 0 })
  }, [state, me])

  async function join(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const nick = String(new FormData(e.currentTarget).get('nick')).trim(), t = Date.now()
    if (!nick) return
    pending.current ||= crypto.randomUUID()
    setBusy(true); setError('')
    try {
      const g = await rpc<GuestState>('join_session', { p_code: code, p_nickname: nick, p_token: pending.current })
      setToken(code, pending.current); setNickname(nick); pending.current = ''; setNotice(''); version.current = 0; take(g, t)
    } catch (x) { setError((x as Error).message) }
    setBusy(false)
  }
  async function answer(slide: string, choice: number) {
    setPicked({ slide, choice }); setError('')
    for (let i = 0; ; i++) {
      try { await rpc('submit_answer', { p_token: getToken(code), p_slide: slide, p_choice: choice }); break }
      catch (x) {
        const known = (x as AppError).code
        if (known === 'already_answered') break
        if (known === 'closed' || i >= 3) { setPicked(undefined); setError((x as Error).message); return }
        await new Promise(r => setTimeout(r, 500 * (i + 1)))
      }
    }
    void sync().catch(() => {})
  }

  const now = useServerNow(state?.phase === 'question')
  const shell = (body: React.ReactNode, cls = '') => <div className={`student ${cls}`}>
    {me && <header className="row between"><b>{me.nickname}</b>{me.score !== undefined && state?.phase !== 'lobby' && <span className="num">{me.score} puntos</span>}</header>}
    <main>{body}</main><p role="alert" className="error">{error}</p></div>

  if (!me || !state) {
    if (room === undefined) return shell(<><Logo /><p className="muted">Conectando…</p></>)
    if (room === null) return shell(<><Logo /><h1>No existe ninguna sesión con ese código</h1><Link className="btn primary" to="/">Escribir otro código</Link></>)
    return shell(<><Logo /><p className="muted">{room.name}</p>{notice && <p role="status">{notice}</p>}
      {room.open ? <form onSubmit={join} className="stack"><label htmlFor="nick"><h1>¿Cómo quieres que te llamemos?</h1></label>
        <input id="nick" name="nick" maxLength={24} autoComplete="nickname" defaultValue={getNickname()} required autoFocus />
        <p className="muted">Se verá en la pantalla de clase. No hace falta tu nombre completo.</p>
        <button className="btn primary big" disabled={busy}>Entrar</button></form>
        : <div className="wait"><h1><Mix>Esperando al profesor</Mix></h1><p>La sesión se abrirá aquí sola. No cierres esta página.</p></div>}</>)
  }

  const { slide, phase } = state
  if (phase === 'lobby') return shell(<div className="wait"><h1><Mix>Ya estás dentro</Mix></h1><p>Tu apodo aparece en la pantalla. La primera pregunta llegará aquí.</p></div>)
  if (phase === 'question' && slide) {
    const starts = Date.parse(state.starts_at!), ends = Date.parse(state.ends_at!)
    if (now < starts) return shell(<div className="countdown"><p>Pregunta {slide.index + 1} de {slide.total}</p><strong>{Math.max(1, Math.ceil((starts - now) / 1000))}</strong></div>)
    const choice = picked?.slide === slide.id ? picked.choice : me.choice, over = now > ends
    return shell(<><Question text={slide.question} value={Math.max(0, Math.ceil((ends - now) / 1000))} fraction={Math.max(0, (ends - now) / (ends - starts))} />
      <div className="answers">{slide.options.map((o, i) => <button key={i} className={`c${i} ${choice === i ? 'chosen' : choice !== null ? 'dim' : ''}`} aria-pressed={choice === i}
        disabled={choice !== null || over} onClick={() => void answer(slide.id, i)}><span className="letter">{LETTERS[i]}</span>{o}</button>)}</div>
      <p role="status" className="answered">{me.choice !== null ? 'Respuesta enviada. Espera al resto.' : choice !== null ? 'Enviando…' : over ? 'Se acabó el tiempo.' : ''}</p></>)
  }
  if (phase === 'results' && slide) return shell(<>
    {slide.type === 'quiz' && <div className={`verdict ${me.correct ? 'ok' : 'no'}`} role="status"><strong>{me.correct ? '¡Correcta!' : me.choice === null ? 'Sin respuesta' : 'Incorrecta'}</strong>
      <span>{me.correct ? `+${me.points} puntos` : `Era: ${slide.options[state.correct!]}`}</span></div>}
    <h2>{slide.question}</h2><Chart chart={slide.chart} quiz={slide.type === 'quiz'} options={slide.options} counts={state.counts ?? []} correct={state.correct} mine={me.choice} /></>)
  const place = <div className="place"><span>{ended ? 'Has quedado en el puesto' : 'Vas en el puesto'}</span><strong>{me.rank}</strong><span>{me.score} puntos</span></div>
  if (phase === 'leaderboard') return shell(<>{place}<Board top={state.top ?? []} /></>)
  return shell(<>{state.scored ? <><h1><Mix>Final</Mix></h1>{place}<Board top={state.top ?? []} podium /></> : <h1><Mix>Gracias por participar</Mix></h1>}
    {room?.open && <button className="btn primary big" onClick={() => leave('')}>Unirme a la nueva sesión</button>}
    <Link to="/">Ver mis respuestas</Link></>)
}

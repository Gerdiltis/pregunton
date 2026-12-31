import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { rpc, supabase } from '../lib/supabase'
import { listen, pushToAll, syncClock, useServerNow } from '../lib/realtime'
import { LETTERS, type HostState } from '../lib/types'
import { Mix } from '../components/pixel'
import { Chart } from '../components/charts'
import { Board, Code, CopyLink, Dialog, formatCode, joinUrl, Logo, QR, Question } from '../components/ui'

export default function Present() {
  const { id } = useParams()
  const [state, setState] = useState<HostState>(), [code, setCode] = useState('')
  const [error, setError] = useState(''), [busy, setBusy] = useState(false), [ending, setEnding] = useState(false), [people, setPeople] = useState(false)
  const session = useRef(''), auto = useRef(0)

  const accept = useCallback((s: HostState) => setState(old => old && old.session_id === s.session_id && old.version > s.version ? old : s), [])
  const refresh = useCallback(async () => {
    const t = Date.now(), s = await rpc<HostState>('host_state', { p_session: session.current })
    syncClock(s.server_now, t); accept(s); setError('')
  }, [accept])

  const open = useCallback(async () => {
    try {
      const { data } = await supabase.from('presentations').select('join_code').eq('id', id!).maybeSingle()
      setCode(data?.join_code ?? '')
      session.current = await rpc<string>('start_session', { p_presentation: id })
      await refresh()
    } catch (e) { setError((e as Error).message) }
  }, [id, refresh])
  useEffect(() => { void open() }, [open])

  const ended = state?.phase === 'ended'
  useEffect(() => {
    if (!state?.session_id || ended) return
    let stop = false, timer = 0
    const tick = async () => {
      try { await refresh() } catch (e) { setError((e as Error).message) }
      if (!stop) timer = window.setTimeout(tick, 1000)
    }
    timer = window.setTimeout(tick, 1000)
    return () => { stop = true; clearTimeout(timer) }
  }, [state?.session_id, ended, refresh])

  // La primera conexión del día prepara el tiempo real en Supabase: que sea la del profesor.
  const live = state?.session_id
  useEffect(() => live && !ended ? listen(live, 'profesor', () => {}, () => {}) : undefined, [live, ended])

  const advance = useCallback(async (end = false) => {
    if (!state) return
    setBusy(true)
    try {
      const t = Date.now(), s = await rpc<HostState>('advance_session', { p_session: state.session_id, p_version: state.version, p_end: end })
      syncClock(s.server_now, t); accept(s); setError('')
      void pushToAll(s.session_id, s.shards)
    } catch (e) { setError((e as Error).message); auto.current = 0 }
    setBusy(false)
  }, [state, accept])

  const now = useServerNow(state?.phase === 'question')
  const starts = state?.starts_at ? Date.parse(state.starts_at) : 0, ends = state?.ends_at ? Date.parse(state.ends_at) : 0
  // Cierre automático: al acabar el tiempo (con margen para la red) o cuando han respondido todos.
  const everyone = !!state && state.participants.length > 0 && state.answered >= state.participants.length
  const due = state?.phase === 'question' && now > starts && (now > ends + 1200 || everyone)
  useEffect(() => {
    if (due && !busy && state && auto.current !== state.version) { auto.current = state.version; void advance() }
  }, [due, busy, state, advance])

  if (!state) return <main className="narrow"><Logo /><p role="alert" className="error">{error}</p>
    {error ? <div className="row"><Link className="btn primary" to={`/admin/editar/${id}`}>Revisar preguntas</Link><Link className="btn" to="/admin">Volver al panel</Link></div> : <p className="muted">Abriendo la sesión…</p>}</main>

  const { phase, slide } = state, counting = phase === 'question' && now < starts
  const left = Math.max(0, Math.ceil((ends - now) / 1000))
  const nextLabel = phase === 'lobby' ? 'Empezar' : phase === 'question' ? 'Cerrar pregunta'
    : phase === 'results' && slide && slide.index + 1 < slide.total && slide.type === 'quiz' ? 'Ver clasificación'
      : slide && slide.index + 1 < slide.total ? 'Siguiente pregunta' : 'Ver final'

  return <div className="stage">
    <header className="row between"><span className="stage-name">{state.name}</span>
      {phase !== 'lobby' && !ended && <span>Únete con el código <b>{formatCode(code)}</b></span>}
      <button className="btn quiet" onClick={() => setPeople(true)}>{state.participants.length} {state.participants.length === 1 ? 'participante' : 'participantes'}</button></header>
    <main>
      {phase === 'lobby' && <div className="lobby">
        <div className="share"><QR code={code} size={360} /><CopyLink code={code} /></div>
        <div><h1>Escanea el <i>QR</i> o entra en</h1><p className="url">{joinUrl(code).replace(/^https?:\/\//, '')}</p><Code code={code} />
          <ul className="chips" aria-label="Participantes">{state.participants.map(p => <li key={p.id}>{p.nickname}</li>)}</ul>
          {!state.participants.length && <p className="muted">Esperando a los primeros participantes…</p>}</div></div>}
      {counting && <div className="countdown"><p>Pregunta {slide!.index + 1} de {slide!.total}</p><strong>{Math.max(1, Math.ceil((starts - now) / 1000))}</strong></div>}
      {phase === 'question' && !counting && slide && <><Question text={slide.question} value={left} fraction={Math.min(1, Math.max(0, (ends - now) / (ends - starts)))} />
        <ul className="answers">{slide.options.map((o, i) => <li key={i} className={`c${i}`}><span className="letter">{LETTERS[i]}</span>{o}</li>)}</ul>
        <p className="answered"><b>{state.answered}</b> de {state.participants.length} han respondido</p></>}
      {phase === 'results' && slide && <><Question text={slide.question} /><Chart chart={slide.chart} quiz={slide.type === 'quiz'} options={slide.options} counts={state.counts ?? []} correct={state.correct} /></>}
      {phase === 'leaderboard' && <><h1><Mix>Clasificación</Mix></h1><Board top={state.top ?? []} /></>}
      {ended && (state.scored ? <><h1><Mix>Podio final</Mix></h1><Board top={state.top ?? []} podium /></> : <h1 className="thanks"><Mix>Gracias por participar</Mix></h1>)}
    </main>
    <footer className="row between">
      {ended ? <div className="row"><Link className="btn" to="/admin">Volver al panel</Link>{state.starts_at && <Link className="btn" to={`/admin/resultados/${id}?s=${state.session_id}`}>Ver resultados</Link>}</div> : <button className="btn quiet" onClick={() => setEnding(true)}>Terminar sesión</button>}
      <p role="alert" className="error">{error}</p>
      {ended ? <button className="btn primary" onClick={() => void open()}>Presentar otra vez</button>
        : <button className="btn primary big" disabled={busy || counting} onClick={() => void advance()}>{nextLabel}</button>}
    </footer>
    {ending && <Dialog title="¿Terminar la sesión?" onClose={() => setEnding(false)}><p>Los participantes pasarán a la pantalla final.</p>
      <div className="row end"><button className="btn" onClick={() => setEnding(false)}>Seguir</button><button className="btn danger solid" onClick={() => { setEnding(false); void advance(true) }}>Terminar sesión</button></div></Dialog>}
    {people && <Dialog title="Participantes" onClose={() => setPeople(false)}>
      <ul className="people">{state.participants.map(p => <li key={p.id} className="row between">{p.nickname}
        <button className="btn quiet danger" aria-label={`Expulsar a ${p.nickname}`} onClick={() => void rpc('kick_participant', { p_participant: p.id }).then(refresh).catch(e => setError(e.message))}>Expulsar</button></li>)}</ul>
      {!state.participants.length && <p className="muted">Todavía no ha entrado nadie.</p>}
      <div className="row end"><button className="btn primary" onClick={() => setPeople(false)}>Cerrar</button></div></Dialog>}
  </div>
}

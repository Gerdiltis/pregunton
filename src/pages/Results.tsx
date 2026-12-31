import { useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { rpc, supabase } from '../lib/supabase'
import { answersOf, asPercent, hitRate, longDate, overallRate, type Results as Data } from '../lib/results'
import { Mix } from '../components/pixel'
import { Chart } from '../components/charts'

interface Item { id: string; created_at: string; participants: { count: number }[] }

export default function Results() {
  const { id } = useParams(), [query, setQuery] = useSearchParams()
  const [name, setName] = useState(''), [list, setList] = useState<Item[]>(), [data, setData] = useState<{ id: string; r: Data }>()
  const [error, setError] = useState(''), [busy, setBusy] = useState('')

  useEffect(() => {
    let off = false
    void Promise.all([
      supabase.from('presentations').select('name').eq('id', id!).maybeSingle(),
      supabase.from('sessions').select('id,created_at,participants(count)').eq('presentation_id', id!).eq('phase', 'ended').gt('shown', 0)
        .eq('participants.kicked', false).order('created_at', { ascending: false }),
    ]).then(([p, s]) => {
      if (off) return
      if (p.error || s.error) return setError('No se han podido cargar los resultados. Recarga la página.')
      if (!p.data) return setError('No se ha encontrado esta presentación.')
      setName(p.data.name); setList(s.data as Item[])
    })
    return () => { off = true }
  }, [id])

  const current = list?.find(s => s.id === query.get('s'))?.id ?? list?.[0]?.id
  useEffect(() => {
    if (!current) return
    let off = false
    setError('')
    rpc<Data>('session_results', { p_session: current }).then(r => { if (!off) setData({ id: current, r }) }, e => { if (!off) setError(e.message) })
    return () => { off = true }
  }, [current])

  async function save(kind: 'Excel' | 'PDF') {
    if (!data) return
    setBusy(kind); setError('')
    try { const x = await import('../lib/export'); await (kind === 'Excel' ? x.downloadExcel : x.downloadPdf)(data.r) }
    catch (e) { console.error(e); setError(`No se ha podido crear el ${kind}. Vuelve a intentarlo.`) }
    setBusy('')
  }

  const r = data && data.id === current ? data.r : undefined, quiz = r?.slides.some(s => s.type === 'quiz')
  return <main className="wide results">
    <header><Link to="/admin">Volver al panel</Link></header>
    <div><h1><Mix>Resultados</Mix></h1><p className="muted">{name}</p></div>
    <p role="alert" className="error">{error}</p>
    {list?.length === 0 && <div className="empty stack"><p>Todavía no hay sesiones terminadas. Los resultados aparecerán aquí cuando acabes la primera.</p>
      <div><Link className="btn primary" to={`/admin/presentar/${id}`}>Presentar</Link></div></div>}
    {!!list?.length && <div className="row between tools">
      <label>Sesión<select value={current} onChange={e => setQuery({ s: e.target.value }, { replace: true })}>{list.map(s => {
        const n = s.participants[0]?.count ?? 0
        return <option key={s.id} value={s.id}>{longDate(s.created_at)} ({n} {n === 1 ? 'participante' : 'participantes'})</option>
      })}</select></label>
      <div className="row"><button className="btn primary" disabled={!r || !!busy} onClick={() => void save('Excel')}>{busy === 'Excel' ? 'Creando Excel…' : 'Descargar Excel'}</button>
        <button className="btn primary" disabled={!r || !!busy} onClick={() => void save('PDF')}>{busy === 'PDF' ? 'Creando PDF…' : 'Descargar PDF'}</button></div></div>}
    {!!list?.length && <p className="muted note">El Excel incluye los apodos. El PDF solo lleva totales y gráficas.</p>}
    {r && <>
      <dl className="stats"><div><dt>Participantes</dt><dd>{r.participants.length}</dd></div><div><dt>Preguntas</dt><dd>{r.slides.length}</dd></div>
        <div><dt>Acierto medio</dt><dd>{asPercent(overallRate(r))}</dd></div></dl>
      <ol className="slides">{r.slides.map((s, i) => <li key={s.id} aria-label={`Resultado ${i + 1}`}>
        <div><p className="muted">{i + 1}. {s.type === 'quiz' ? 'Quiz' : 'Encuesta'} · {answersOf(s)} de {r.participants.length} han respondido{hitRate(s) !== null && ` · ${asPercent(hitRate(s))} de acierto`}</p>
          <h2>{s.question}</h2></div>
        <Chart chart={s.chart} quiz={s.type === 'quiz'} options={s.options} counts={s.counts} correct={s.correct} /></li>)}</ol>
      {quiz && r.participants.length > 0 && <section className="stack"><h2>Clasificación</h2><div className="scroll"><table>
        <thead><tr><th>Puesto</th><th>Apodo</th><th>Aciertos</th><th>Puntos</th></tr></thead>
        <tbody>{r.participants.map(p => <tr key={p.id}><td>{p.rank}</td><td>{p.nickname}</td><td>{p.hits}</td><td>{p.score}</td></tr>)}</tbody></table></div></section>}
    </>}
  </main>
}

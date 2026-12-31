import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { rpc, supabase } from '../lib/supabase'
import { ChartIcon, CHARTS } from '../components/charts'
import { LETTERS, type EditSlide, type SlideType } from '../lib/types'

const blank = (type: SlideType): EditSlide => ({
  id: crypto.randomUUID(), type, question: '', options: ['', ''], seconds: 20, points: 1000, correct: null, chart: 'bars',
})
interface Doc { name: string; slides: EditSlide[] }

export default function Editor() {
  const { id } = useParams(), go = useNavigate()
  const [doc, setDoc] = useState<Doc>(), [error, setError] = useState(''), [status, setStatus] = useState('Guardado')
  const latest = useRef<Doc>(undefined), dirty = useRef(false), queue = useRef<Promise<unknown>>(Promise.resolve())

  useEffect(() => {
    void supabase.from('presentations').select('name,slides(*,slide_answers(correct))').eq('id', id!)
      .order('position', { referencedTable: 'slides' }).maybeSingle().then(({ data }) => {
        if (!data) return setError('No se ha encontrado esta presentación.')
        const d: Doc = { name: data.name, slides: (data.slides as (EditSlide & { slide_answers: { correct: number } | null })[])
          .map(({ slide_answers, id, type, question, options, seconds, points, chart }) => ({ id, type, question, options, seconds, points, chart, correct: slide_answers?.correct ?? null })) }
        latest.current = d; setDoc(d)
      })
  }, [id])

  // Los guardados van en fila para que uno antiguo no pise a otro más nuevo.
  const save = useCallback(() => {
    const next = queue.current.then(async () => {
      if (!dirty.current || !latest.current) return true
      dirty.current = false
      const d = latest.current
      try {
        await rpc('save_presentation', { p_id: id, p_name: d.name.trim() || 'Sin nombre', p_slides: d.slides })
        if (!dirty.current) setStatus('Guardado')
        setError(''); return true
      } catch (e) { dirty.current = true; setStatus('Sin guardar'); setError((e as Error).message); return false }
    })
    queue.current = next
    return next
  }, [id])

  useEffect(() => {
    if (!dirty.current) return
    const t = setTimeout(() => void save(), 700)
    return () => clearTimeout(t)
  }, [doc, save])
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (dirty.current) e.preventDefault() }
    addEventListener('beforeunload', warn)
    return () => { removeEventListener('beforeunload', warn); void save() }
  }, [save])

  function change(d: Doc) { latest.current = d; dirty.current = true; setStatus('Guardando…'); setDoc(d) }
  if (!doc) return <main className="wide"><Link to="/admin">Volver al panel</Link><p role="alert" className="error">{error}</p></main>

  const { slides } = doc
  const set = (i: number, patch: Partial<EditSlide>) => change({ ...doc, slides: slides.map((s, k) => k === i ? { ...s, ...patch } : s) })
  const move = (i: number, by: number) => {
    const a = [...slides];[a[i], a[i + by]] = [a[i + by], a[i]]; change({ ...doc, slides: a })
  }
  const add = (s: EditSlide) => change({ ...doc, slides: [...slides, s] })

  return <main className="wide">
    <header className="row between sticky"><Link to="/admin">Volver al panel</Link>
      <div className="row"><span className="muted" role="status">{status}</span>
        <button className="btn primary" onClick={async () => { if (await save()) go(`/admin/presentar/${id}`) }}>Presentar</button></div></header>
    <p role="alert" className="error">{error}</p>
    <label className="title-field">Nombre de la presentación<input value={doc.name} maxLength={120} onChange={e => change({ ...doc, name: e.target.value })} /></label>
    <ol className="slides">{slides.map((s, i) => <li key={s.id} aria-label={`Pregunta ${i + 1}`}>
      <div className="row between"><h2>{i + 1}. {s.type === 'quiz' ? 'Quiz' : 'Encuesta'}</h2>
        <div className="row">
          <button className="btn quiet" disabled={i === 0} onClick={() => move(i, -1)}>Subir</button>
          <button className="btn quiet" disabled={i === slides.length - 1} onClick={() => move(i, 1)}>Bajar</button>
          <button className="btn quiet danger" onClick={() => change({ ...doc, slides: slides.filter((_, k) => k !== i) })}>Quitar</button>
        </div></div>
      <label>Pregunta<textarea rows={2} maxLength={300} value={s.question} onChange={e => set(i, { question: e.target.value })} /></label>
      <fieldset><legend>{s.type === 'quiz' ? 'Opciones. Marca la correcta.' : 'Opciones'}</legend>
        {s.options.map((o, k) => <div className={`option c${k}`} key={k}>
          <span className="letter">{LETTERS[k]}</span>
          <input aria-label={`Opción ${LETTERS[k]}`} maxLength={120} value={o} onChange={e => set(i, { options: s.options.map((x, m) => m === k ? e.target.value : x) })} />
          {s.type === 'quiz' && <label className="check"><input type="radio" name={s.id} checked={s.correct === k} onChange={() => set(i, { correct: k })} />Correcta</label>}
          {s.options.length > 2 && <button className="btn quiet" aria-label={`Quitar opción ${LETTERS[k]}`} onClick={() => set(i, {
            options: s.options.filter((_, m) => m !== k),
            correct: s.correct === null || s.correct === k ? null : s.correct > k ? s.correct - 1 : s.correct,
          })}>Quitar</button>}
        </div>)}
        {s.options.length < 6 && <button className="btn quiet" onClick={() => set(i, { options: [...s.options, ''] })}>Añadir opción</button>}
      </fieldset>
      <fieldset><legend>Gráfica de resultados</legend><div className="row">{CHARTS.map(c => <label key={c.id} className="pick">
        <input type="radio" name={`${s.id}-chart`} checked={s.chart === c.id} onChange={() => set(i, { chart: c.id })} /><ChartIcon id={c.id} />{c.name}</label>)}</div></fieldset>
      <div className="row">
        <label>Tiempo<select value={s.seconds} onChange={e => set(i, { seconds: +e.target.value })}>{[5, 10, 20, 30, 45, 60, 90, 120].map(n => <option key={n} value={n}>{n} segundos</option>)}</select></label>
        {s.type === 'quiz' && <label>Puntos<select value={s.points} onChange={e => set(i, { points: +e.target.value })}><option value={0}>Sin puntos</option><option value={1000}>1000</option><option value={2000}>2000 (doble)</option></select></label>}
      </div>
    </li>)}</ol>
    <div className="row add"><button className="btn" onClick={() => add(blank('quiz'))}>Añadir quiz</button>
      <button className="btn" onClick={() => add({ ...blank('quiz'), options: ['Verdadero', 'Falso'] })}>Añadir verdadero o falso</button>
      <button className="btn" onClick={() => add(blank('poll'))}>Añadir encuesta</button></div>
  </main>
}

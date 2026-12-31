import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Logo } from '../components/ui'
import { clearHistory, getHistory } from '../lib/guest'

export default function Home() {
  const go = useNavigate()
  const [code, setCode] = useState(''), [history, setHistory] = useState(getHistory)
  const digits = code.replace(/\D/g, '')
  function submit(e: FormEvent) { e.preventDefault(); if (digits.length === 6) go(`/j/${digits}`) }
  return <main className="narrow home"><Logo />
    <form onSubmit={submit} className="stack">
      <label htmlFor="code"><h1>Escribe el <i>código</i> de la pantalla</h1></label>
      <input id="code" className="code-input" inputMode="numeric" autoComplete="off" autoFocus maxLength={7}
        placeholder="000 000" value={code} onChange={e => setCode(e.target.value)} />
      <button className="btn primary big" disabled={digits.length !== 6}>Unirme</button>
    </form>
    {history.length > 0 && <section><div className="row between"><h2>Tus respuestas</h2>
      <button className="btn quiet" onClick={() => { clearHistory(); setHistory([]) }}>Borrar historial</button></div>
      <p className="muted">Este historial está guardado en este navegador.</p>
      <ul className="history">{history.map(h => <li key={h.key}><b>{h.question}</b>
        <span>{h.answer ?? 'Sin responder'}{h.correct !== null && (h.correct ? ` · Correcta, ${h.points} puntos` : ' · Incorrecta')}</span>
        <small className="muted">{h.name}, {new Date(h.at).toLocaleDateString('es')}</small></li>)}</ul></section>}
    <footer><Link to="/admin">Soy el profesor</Link></footer>
  </main>
}

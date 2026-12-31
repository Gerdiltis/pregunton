import { useEffect, useRef, useState, type ReactNode } from 'react'
import { toCanvas } from 'qrcode'
import { Mark, Mix } from './pixel'
import { LETTERS, type LiveState, type Ranked } from '../lib/types'

export const joinUrl = (code: string) => `${location.origin}${location.pathname}#/j/${code}`
export const formatCode = (c: string) => `${c.slice(0, 3)} ${c.slice(3)}`

export function Logo() {
  return <span className="logo"><Mix>Preguntón</Mix></span>
}

export function QR({ code, size = 280 }: { code: string; size?: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (ref.current) void toCanvas(ref.current, joinUrl(code), { width: size * 2, margin: 2, color: { dark: '#000000', light: '#ffffff' } })
      .then(() => ref.current?.removeAttribute('style'))
  }, [code, size])
  return <canvas ref={ref} className="qr" role="img" aria-label={`Código QR para unirse con el código ${code}`} />
}

export function CopyLink({ code }: { code: string }) {
  const [done, setDone] = useState(false)
  return <button className="btn" onClick={async () => {
    try { await navigator.clipboard.writeText(joinUrl(code)); setDone(true); setTimeout(() => setDone(false), 2000) }
    catch { prompt('Copia el enlace:', joinUrl(code)) }
  }}>{done ? 'Enlace copiado' : 'Copiar enlace'}</button>
}

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  return <dialog ref={ref} onClose={onClose} aria-label={title}>
    <h2>{title}</h2>{children}
  </dialog>
}

/** El código, una cifra por celda. */
export function Code({ code }: { code: string }) {
  return <p className="code"><span className="sr">{formatCode(code)}</span>{[...code].map((d, i) => <span key={i} aria-hidden>{d}</span>)}</p>
}

export function Question({ text, value, fraction }: { text: string; value?: number; fraction?: number }) {
  const clean = text.trim().replace(/^¿\s*/, '').replace(/\s*\?$/, '')
  return <div className={`question ${clean.length > 90 ? 'long' : ''} ${value !== undefined && value <= 5 ? 'urgent' : ''}`}>
    <Mark open /><h1>{clean}</h1><Mark value={value} fraction={fraction} />
  </div>
}

export function Bars({ state, mine }: { state: LiveState; mine?: number | null }) {
  const counts = state.counts ?? [], total = counts.reduce((a, b) => a + b, 0)
  const quiz = state.slide?.type === 'quiz'
  return <ul className="bars">
    {state.slide?.options.map((o, i) => {
      const pct = total ? Math.round(((counts[i] ?? 0) / total) * 100) : 0
      const right = quiz && state.correct === i
      return <li key={i} className={`c${i} ${quiz && !right ? 'dim' : ''}`}>
        <span className="letter">{LETTERS[i]}</span>
        <div><div className="bar-label"><span>{o}{right && <b className="tag ok">Correcta</b>}{mine === i && <b className="tag">Tu respuesta</b>}</span>
          <span className="num">{counts[i] ?? 0} · {pct} %</span></div>
          <div className="track"><i style={{ width: `${pct}%` }} /></div></div>
      </li>
    })}
  </ul>
}

export function Board({ top, podium }: { top: Ranked[]; podium?: boolean }) {
  if (!top.length) return <p className="muted">Todavía no hay participantes.</p>
  return <ol className={`board ${podium ? 'podium' : ''}`}>
    {top.map(t => <li key={t.nickname} className={`r${t.rank}`}>
      <span className="rank">{t.rank}</span><span className="who">{t.nickname}</span><span className="num">{t.score}</span>
    </li>)}
  </ol>
}

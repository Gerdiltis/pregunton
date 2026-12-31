import { useEffect, useRef, useState, type ReactNode } from 'react'
import { toCanvas } from 'qrcode'
import { LETTERS, type LiveState, type Ranked } from '../lib/types'

export const joinUrl = (code: string) => `${location.origin}${location.pathname}#/j/${code}`
export const formatCode = (c: string) => `${c.slice(0, 3)} ${c.slice(3)}`

export function Logo() {
  return <span className="logo"><span aria-hidden>¿</span>Preguntón<span aria-hidden>?</span></span>
}

export function QR({ code, size = 280 }: { code: string; size?: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (ref.current) void toCanvas(ref.current, joinUrl(code), { width: size * 2, margin: 2, color: { dark: '#14213d', light: '#ffffff' } })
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

/** Signo de cierre cuyo punto es el temporizador. */
function ClosingMark({ value, fraction }: { value?: number; fraction?: number }) {
  const len = 2 * Math.PI * 23
  return <svg className="mark close" viewBox="0 0 100 170" aria-hidden>
    <path d="M18 42a32 32 0 1 1 48 28c-11 6.500-16 13-16 27" />
    <circle className="dot" cx="50" cy="141" r="23" />
    {fraction !== undefined && <circle className="ring" cx="50" cy="141" r="23" strokeDasharray={len}
      strokeDashoffset={len * (1 - fraction)} transform="rotate(-90 50 141)" />}
    {value !== undefined && <text x="50" y="142" textAnchor="middle" dominantBaseline="central">{value}</text>}
  </svg>
}
export function Question({ text, value, fraction }: { text: string; value?: number; fraction?: number }) {
  const clean = text.trim().replace(/^¿\s*/, '').replace(/\s*\?$/, '')
  return <div className={`question ${clean.length > 90 ? 'long' : ''} ${value !== undefined && value <= 5 ? 'urgent' : ''}`}>
    <svg className="mark open" viewBox="0 0 100 170" aria-hidden>
      <circle className="dot" cx="50" cy="29" r="16" /><path d="M82 128a32 32 0 1 1-48-28c11-6.500 16-13 16-27" />
    </svg>
    <h1>{clean}</h1>
    <ClosingMark value={value} fraction={fraction} />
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

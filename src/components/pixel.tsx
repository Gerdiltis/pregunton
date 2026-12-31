import { Fragment } from 'react'

/** Dibujo de píxeles: cada «X» es un cuadrado. */
const ART = {
  star: ['.....X.....', '.X...X...X.', '..X..X..X..', '...X.X.X...', '....XXX....', 'XXXXXXXXXXX', '....XXX....', '...X.X.X...', '..X..X..X..', '.X...X...X.', '.....X.....'],
  arrow: ['.........X', 'X.......X.', 'X......X..', 'X.....X...', 'X....X....', 'X...X.....', 'X..X......', 'X.X.......', 'XX........', 'XXXXXXXXX.'],
  mark: ['..XXXX..', '.XXXXXX.', 'XXX..XXX', 'XX....XX', '......XX', '.....XXX', '....XXX.', '...XXX..', '...XX...', '...XX...'],
}
const rects = (rows: string[], u: number) => rows.flatMap((r, y) => [...r].map((c, x) =>
  c === 'X' ? <rect key={`${x}-${y}`} x={x * u} y={y * u} width={u} height={u} /> : null))

export function Pixel({ name, className = '' }: { name: 'star' | 'arrow'; className?: string }) {
  const a = ART[name]
  return <svg className={`pixel ${className}`} viewBox={`0 0 ${a[0].length} ${a.length}`} shapeRendering="crispEdges" aria-hidden>{rects(a, 1)}</svg>
}

/** Signo de interrogación; el punto del cierre es el reloj. */
export function Mark({ open, value, fraction }: { open?: boolean; value?: number; fraction?: number }) {
  return <svg className={`mark ${open ? 'open' : 'close'}`} viewBox="0 0 80 156" aria-hidden>
    <g transform={open ? 'rotate(180 40 78)' : undefined}>
      <g shapeRendering="crispEdges">{rects(ART.mark, 10)}
        {value === undefined ? <rect x="30" y="112" width="20" height="20" /> : <rect className="dot" x="17" y="108" width="46" height="46" />}</g>
      {fraction !== undefined && <rect className="ring" x="17" y="108" width="46" height="46" pathLength={1} strokeDasharray={`${fraction} 1`} />}
    </g>
    {value !== undefined && <text x="40" y="132" textAnchor="middle" dominantBaseline="central">{value}</text>}
  </svg>
}

/** Titular que alterna redonda y cursiva dentro de cada palabra. */
export function Mix({ children }: { children: string }) {
  return <>{children.split(' ').map((w, i) => {
    const cut = w.length > 6 ? [1, 2, 4, 7] : w.length > 3 ? [1, 3] : []
    let at = 0
    const parts = [...cut, w.length].filter(c => c <= w.length).map((c, k) => { const t = w.slice(at, c); at = c; return k % 2 ? <i key={k}>{t}</i> : <Fragment key={k}>{t}</Fragment> })
    return <Fragment key={i}>{i > 0 && ' '}{parts}</Fragment>
  })}</>
}

/** Celdas decorativas sobre la cuadrícula del fondo. */
export function Deco() {
  return <div className="deco" aria-hidden>
    {['a', 'b', 'c'].map(c => <span key={c} className={`cell sparks ${c}`}>{[0, 1, 2, 3].map(i =>
      <svg key={i} viewBox="0 0 16 16"><path d="M8 0c.4 5 2 7.200 8 8-6 .8-7.600 3-8 8-.4-5-2-7.200-8-8 6-.8 7.600-3 8-8z" /></svg>)}</span>)}
    <span className="cell d"><Pixel name="star" /></span>
    <span className="cell e"><Pixel name="arrow" /></span>
  </div>
}

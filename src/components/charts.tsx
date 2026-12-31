import { LETTERS, type ChartType } from '../lib/types'

export interface ChartData {
  chart: ChartType; quiz: boolean; options: string[]; counts: number[]; correct?: number | null; mine?: number | null
}
export const percent = (n: number, total: number) => total ? Math.round((n / total) * 100) : 0
export const sum = (a: number[]) => a.reduce((x, y) => x + y, 0)

function Tags({ d, i }: { d: ChartData; i: number }) {
  return <>{d.quiz && d.correct === i && <b className="tag ok">Correcta</b>}{d.mine === i && <b className="tag">Tu respuesta</b>}</>
}
const dim = (d: ChartData, i: number) => d.quiz && d.correct !== i ? 'dim' : ''

function Bars({ d, total }: { d: ChartData; total: number }) {
  return <ul className="bars">{d.options.map((o, i) => <li key={i} className={`c${i} ${dim(d, i)}`}>
    <span className="letter">{LETTERS[i]}</span>
    <div><div className="bar-label"><span>{o}<Tags d={d} i={i} /></span><span className="num">{d.counts[i] ?? 0} · {percent(d.counts[i] ?? 0, total)} %</span></div>
      <div className="track"><i style={{ width: `${percent(d.counts[i] ?? 0, total)}%` }} /></div></div>
  </li>)}</ul>
}

/** Leyenda y tabla a la vez: texto, votos y porcentaje de cada opción. */
function Legend({ d, total }: { d: ChartData; total: number }) {
  return <ul className="legend">{d.options.map((o, i) => <li key={i} className={`c${i}`}>
    <span className="letter">{LETTERS[i]}</span><span className="what">{o}<Tags d={d} i={i} /></span>
    <span className="num">{d.counts[i] ?? 0} · {percent(d.counts[i] ?? 0, total)} %</span></li>)}</ul>
}

function Columns({ d }: { d: ChartData }) {
  const max = Math.max(1, ...d.counts)
  return <div className="columns" aria-hidden>{d.options.map((_, i) => <div key={i} className={`c${i} ${dim(d, i)}`}>
    <div className="col"><span className="num">{d.counts[i] ?? 0}</span><i style={{ height: `${((d.counts[i] ?? 0) / max) * 86}%` }} /></div>
    <span className="letter">{LETTERS[i]}</span></div>)}</div>
}

function Donut({ d, total }: { d: ChartData; total: number }) {
  const R = 70, len = 2 * Math.PI * R, slices = d.counts.filter(Boolean).length
  let at = 0
  return <svg className="donut" viewBox="0 0 200 200" aria-hidden>
    {!total && <circle className="hollow" cx="100" cy="100" r={R} />}
    {d.counts.map((n, i) => {
      if (!n) return null
      const part = (n / total) * len, gap = slices > 1 ? Math.min(3, part / 2) : 0, start = at
      at += part
      return <circle key={i} className={`c${i} ${dim(d, i)}`} cx="100" cy="100" r={R} transform="rotate(-90 100 100)"
        strokeDasharray={`${part - gap} ${len}`} strokeDashoffset={-start} />
    })}
    <text className="total" x="100" y="96" textAnchor="middle" dominantBaseline="central">{total}</text>
    <text className="unit" x="100" y="128" textAnchor="middle">{total === 1 ? 'voto' : 'votos'}</text>
  </svg>
}

export function Chart(d: ChartData) {
  const total = sum(d.counts)
  if (d.chart === 'columns') return <div className="figure"><Columns d={d} /><Legend d={d} total={total} /></div>
  if (d.chart === 'donut') return <div className="figure"><Donut d={d} total={total} /><Legend d={d} total={total} /></div>
  return <Bars d={d} total={total} />
}

export const CHARTS: { id: ChartType; name: string }[] = [
  { id: 'bars', name: 'Barras' }, { id: 'columns', name: 'Columnas' }, { id: 'donut', name: 'Anillo' },
]
export function ChartIcon({ id }: { id: ChartType }) {
  return <svg className="chart-icon" viewBox="0 0 24 24" aria-hidden>
    {id === 'bars' && <path d="M2 3h20v4H2zM2 10h12v4H2zM2 17h7v4H2z" />}
    {id === 'columns' && <path d="M3 10h4v12H3zM10 2h4v20h-4zM17 14h4v8h-4z" />}
    {id === 'donut' && <path fillRule="evenodd" d="M12 1a11 11 0 1 0 0 22 11 11 0 0 0 0-22zm0 6a5 5 0 1 1 0 10 5 5 0 0 1 0-10zM11 1h2v7h-2z" />}
  </svg>
}

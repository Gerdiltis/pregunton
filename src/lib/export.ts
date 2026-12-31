// Genera los archivos en el navegador: ningún dato sale hacia otros servicios.
import serif from '../assets/InstrumentSerif.ttf?url'
import sans from '../assets/InstrumentSans-Regular.ttf?url'
import bold from '../assets/InstrumentSans-SemiBold.ttf?url'
import { LETTERS } from './types'
import { answersOf, asPercent, hitRate, longDate, overallRate, type Results, type ResultSlide } from './results'

const COLORS = ['#1d5fd1', '#c2410c', '#b0208a', '#946200', '#7c3aed', '#0a7d5a']

function download(blob: Blob, r: Results, ext: string) {
  const d = new Date(r.started_at), day = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `${r.name.replace(/[\\/:*?"<>|\u0000-\u001f\s]+/g, ' ').trim() || 'Resultados'} - ${day}.${ext}`
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
}

// ---------- Excel ----------
export async function downloadExcel(r: Results) {
  const { default: write } = await import('write-excel-file/universal')
  // Siempre como texto (un apodo «=1+1» no se ejecuta) y sin caracteres que rompan el archivo.
  const text = (v: string) => ({ value: v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, ''), type: String })
  const num = (v: number | null, format?: string) => v === null ? null : { value: v, type: Number, ...(format && { format }) }
  const head = (names: string[]) => names.map(n => ({ value: n, type: String, fontWeight: 'bold' as const, backgroundColor: '#EDEDED' }))
  const most = Math.max(2, ...r.slides.map(s => s.options.length)), letters = LETTERS.slice(0, most)
  const kind = (s: ResultSlide) => s.type === 'quiz' ? 'Quiz' : 'Encuesta'

  const summary = [
    [text('Presentación'), null, text(r.name)], [text('Fecha'), null, text(longDate(r.started_at))],
    [text('Participantes'), null, num(r.participants.length)], [text('Acierto medio'), null, num(overallRate(r), '0%')], [],
    head(['N.º', 'Tipo', 'Pregunta', 'Respuestas', '% de acierto', 'Correcta', ...letters.flatMap(l => [`Opción ${l}`, `Votos ${l}`])]),
    ...r.slides.map((s, i) => [num(i + 1), text(kind(s)), text(s.question), num(answersOf(s)), num(hitRate(s), '0%'),
      s.correct === null ? null : text(LETTERS[s.correct]), ...letters.flatMap((_, k) => k < s.options.length ? [text(s.options[k]), num(s.counts[k])] : [null, null])]),
  ]
  const quiz = r.slides.filter(s => s.type === 'quiz').length
  const ranking = [head(['Puesto', 'Apodo', 'Puntos', 'Aciertos', 'Preguntas de quiz']),
    ...r.participants.map(p => [num(p.rank), text(p.nickname), num(p.score), num(p.hits), num(quiz)])]
  const given = new Map(r.responses.map(x => [`${x.participant_id}|${x.slide_id}`, x]))
  const detail = [head(['Apodo', 'N.º', 'Pregunta', 'Tipo', 'Opción', 'Respuesta', 'Resultado', 'Puntos', 'Segundos']),
    ...r.participants.flatMap(p => r.slides.map((s, i) => {
      const a = given.get(`${p.id}|${s.id}`)
      return [text(p.nickname), num(i + 1), text(s.question), text(kind(s)), a ? text(LETTERS[a.choice]) : null, text(a ? s.options[a.choice] : 'Sin responder'),
        a && s.type === 'quiz' ? text(a.correct ? 'Correcta' : 'Incorrecta') : null, a && s.type === 'quiz' ? num(a.points) : null, a ? num(a.seconds, '0.0') : null]
    }))]
  const w = (...n: number[]) => n.map(width => ({ width }))
  const blob = await write([
    { sheet: 'Resumen', data: summary, columns: w(6, 10, 50, 12, 13, 10, ...letters.flatMap(() => [26, 9])) },
    { sheet: 'Clasificación', data: ranking, columns: w(9, 28, 10, 10, 18), stickyRowsCount: 1 },
    { sheet: 'Respuestas', data: detail, columns: w(28, 6, 50, 10, 9, 30, 13, 9, 11), stickyRowsCount: 1 },
  ]).toBlob()
  download(blob, r, 'xlsx')
}

// ---------- PDF ----------
async function base64(url: string) {
  const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer())
  let s = ''
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(s)
}
// Lo que cubren las tipografías incrustadas. El resto (², ½, √, π, emojis…) se dibuja con las del sistema.
const COVERED = /^[\u0020-\u007e\u00a1-\u00a3\u00a5\u00a7-\u00ab\u00ae-\u00b0\u00b4\u00b6-\u00b8\u00ba\u00bb\u00bf-\u00ff\u2013\u2014\u2018\u2019\u201c\u201d\u2026\u20ac]*$/
const W = 210, H = 297, M = 18, PT = 0.3528

export async function downloadPdf(r: Results) {
  const [{ jsPDF }, ...fonts] = await Promise.all([import('jspdf'), base64(serif), base64(sans), base64(bold)])
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true })
  const names = ['serif', 'sans', 'bold'] as const
  names.forEach((n, i) => { doc.addFileToVFS(`${n}.ttf`, fonts[i]); doc.addFont(`${n}.ttf`, n, 'normal') })
  doc.setProperties({ title: `Resultados: ${r.name}`, creator: 'Preguntón' })
  type Font = typeof names[number]
  const css = { serif: "400 100px 'Instrument Serif', serif", sans: "400 100px 'Instrument Sans Variable', sans-serif", bold: "600 100px 'Instrument Sans Variable', sans-serif" }
  const pen = document.createElement('canvas').getContext('2d')!

  /** Ancho en mm. */
  function width(t: string, f: Font, size: number) {
    if (COVERED.test(t)) { doc.setFont(f).setFontSize(size); return doc.getTextWidth(t) }
    pen.font = css[f]; return pen.measureText(t).width / 100 * size * PT
  }
  function wrap(t: string, f: Font, size: number, max: number) {
    const lines: string[] = []; let line = ''
    for (let word of t.replace(/\s+/g, ' ').trim().split(' ')) {
      if (line && width(`${line} ${word}`, f, size) <= max) { line += ` ${word}`; continue }
      if (line) lines.push(line)
      while (width(word, f, size) > max) { // palabra más larga que la línea
        const chars = [...word]; let n = chars.length
        while (n > 1 && width(chars.slice(0, n).join(''), f, size) > max) n--
        lines.push(chars.slice(0, n).join('')); word = chars.slice(n).join('')
      }
      line = word
    }
    return [...lines, line]
  }
  function put(t: string, x: number, y: number, f: Font, size: number, o: { color?: string; align?: 'left' | 'center' | 'right' } = {}) {
    if (!t) return
    const w = width(t, f, size), left = o.align === 'right' ? x - w : o.align === 'center' ? x - w / 2 : x
    if (COVERED.test(t)) { doc.setFont(f).setFontSize(size).setTextColor(o.color ?? '#000000'); doc.text(t, left, y); return }
    const px = 5 * size * PT * 4, c = document.createElement('canvas'), g = c.getContext('2d')!
    const scale = px / 100, pad = px * .1; c.width = Math.ceil(w / (size * PT) * px + pad * 2); c.height = Math.ceil(px * 1.5)
    g.scale(scale, scale); g.font = css[f]; g.fillStyle = o.color ?? '#000'; g.fillText(t, 10, 110)
    const mm = size * PT / px
    doc.addImage(c.toDataURL('image/png'), 'PNG', left - pad * mm, y - 1.1 * size * PT, c.width * mm, c.height * mm, undefined, 'SLOW')
  }
  const chip = (i: number, x: number, y: number) => {
    doc.setFillColor(COLORS[i]).rect(x, y, 6, 6, 'F'); put(LETTERS[i], x + 3, y + 4.3, 'bold', 10, { color: '#ffffff', align: 'center' })
  }
  const pct = (s: ResultSlide, i: number) => answersOf(s) ? s.counts[i] / answersOf(s) : 0
  const votes = (s: ResultSlide, i: number) => `${s.counts[i]} · ${Math.round(pct(s, i) * 100)} %`
  const label = (s: ResultSlide, i: number) => s.options[i] + (s.type === 'quiz' && s.correct === i ? ' (correcta)' : '')
  const faded = (s: ResultSlide, i: number, draw: () => void) => {
    const off = s.type === 'quiz' && s.correct !== i
    if (off) doc.setGState(doc.GState({ opacity: .4 })); draw(); if (off) doc.setGState(doc.GState({ opacity: 1 }))
  }

  /** Opciones con votos. Con «bars» incluye la barra. Devuelve el alto; si no hay «y», solo mide. */
  function options(s: ResultSlide, x: number, w: number, y?: number) {
    const bars = s.chart === 'bars'; let h = 0
    s.options.forEach((_, i) => {
      const right = s.type === 'quiz' && s.correct === i, f: Font = right ? 'bold' : 'sans', lines = wrap(label(s, i), f, 10.5, w - 9 - 26)
      if (y !== undefined) {
        const top = y + h
        chip(i, x, top); lines.forEach((l, k) => put(l, x + 9, top + 4.2 + k * 4.8, f, 10.5)); put(votes(s, i), x + w, top + 4.2, 'bold', 10.5, { align: 'right' })
        if (bars) {
          const b = top + lines.length * 4.8 + 1.6
          doc.setFillColor('#ededed').rect(x + 9, b, w - 9, 3.2, 'F')
          if (s.counts[i]) faded(s, i, () => doc.setFillColor(COLORS[i]).rect(x + 9, b, (w - 9) * pct(s, i), 3.2, 'F'))
        }
      }
      h += Math.max(6, lines.length * 4.8 + (bars ? 5 : 0)) + (bars ? 4 : 3)
    })
    return h
  }
  function columns(s: ResultSlide, x: number, y: number) {
    const slot = 62 / s.options.length, wide = Math.min(9, slot * .7), max = Math.max(1, ...s.counts), base = y + 46
    s.options.forEach((_, i) => {
      const c = x + slot * (i + .5), h = s.counts[i] / max * 38
      if (h) faded(s, i, () => doc.setFillColor(COLORS[i]).rect(c - wide / 2, base - h, wide, h, 'F'))
      put(String(s.counts[i]), c, base - h - 1.6, 'bold', 10, { align: 'center' }); chip(i, c - 3, base + 2)
    })
    doc.setDrawColor('#858585').setLineWidth(.25).line(x, base, x + 62, base)
  }
  function donut(s: ResultSlide, x: number, y: number) {
    const cx = x + 31, cy = y + 27, R = 26, hole = 14.5, total = answersOf(s), many = s.counts.filter(Boolean).length > 1
    if (!total) { doc.setDrawColor('#e2e2e2').setLineWidth(R - hole).circle(cx, cy, (R + hole) / 2, 'S') }
    let a = -Math.PI / 2
    s.counts.forEach((n, i) => {
      if (!n) return
      const end = a + n / total * 2 * Math.PI, steps = Math.max(2, Math.ceil((end - a) * 40)), pts: number[][] = []
      for (let k = 0; k <= steps; k++) { const t = a + (end - a) * k / steps; pts.push([cx + R * Math.cos(t), cy + R * Math.sin(t)]) }
      for (let k = steps; k >= 0; k--) { const t = a + (end - a) * k / steps; pts.push([cx + hole * Math.cos(t), cy + hole * Math.sin(t)]) }
      faded(s, i, () => { doc.setFillColor(COLORS[i]); doc.lines(pts.slice(1).map((p, k) => [p[0] - pts[k][0], p[1] - pts[k][1]]), pts[0][0], pts[0][1], [1, 1], 'F', true) })
      a = end
    })
    if (many) { // separación blanca entre porciones
      let t = -Math.PI / 2; doc.setDrawColor('#ffffff').setLineWidth(.7)
      s.counts.forEach(n => { if (n) { doc.line(cx + (hole - .5) * Math.cos(t), cy + (hole - .5) * Math.sin(t), cx + (R + .5) * Math.cos(t), cy + (R + .5) * Math.sin(t)); t += n / total * 2 * Math.PI } })
    }
    put(String(total), cx, cy + 1.5, 'serif', 26, { align: 'center' }); put(total === 1 ? 'voto' : 'votos', cx, cy + 6.5, 'sans', 9, { align: 'center', color: '#636363' })
  }

  let y = M + 8
  for (const l of wrap(r.name, 'serif', 32, W - 2 * M)) { put(l, M, y, 'serif', 32); y += 12 }
  put(longDate(r.started_at), M, y - 3, 'sans', 11, { color: '#636363' }); y += 6
  const stats = [['Participantes', String(r.participants.length)], ['Preguntas', String(r.slides.length)], ['Acierto medio', asPercent(overallRate(r))]], box = (W - 2 * M) / 3
  doc.setDrawColor('#c2c2c2').setLineWidth(.25)
  stats.forEach(([k, v], i) => { doc.setDrawColor('#c2c2c2').setLineWidth(.25).rect(M + box * i, y, box, 22); put(k, M + box * i + 4, y + 6.5, 'sans', 10, { color: '#636363' }); put(v, M + box * i + 4, y + 17.5, 'serif', 26) })
  y += 34

  r.slides.forEach((s, n) => {
    const title = wrap(s.question, 'serif', 19, W - 2 * M), side = s.chart !== 'bars', x = side ? M + 70 : M, w = W - M - x
    const body = Math.max(side ? 58 : 0, options(s, x, w)), tall = title.length * 7.4 + 8 + body
    if (y + tall > H - M - 6) { doc.addPage(); y = M + 6 }
    const rate = hitRate(s), about = [`${n + 1}. ${s.type === 'quiz' ? 'Quiz' : 'Encuesta'}`, `${answersOf(s)} de ${r.participants.length} han respondido`, ...(rate === null ? [] : [`${asPercent(rate)} de acierto`])]
    put(about.join('  ·  '), M, y, 'sans', 10, { color: '#636363' }); y += 7.5
    title.forEach(l => { put(l, M, y, 'serif', 19); y += 7.4 }); y += .5
    if (s.chart === 'columns') columns(s, M, y); if (s.chart === 'donut') donut(s, M, y)
    options(s, x, w, y); y += body + 11
  })
  const pages = doc.getNumberOfPages()
  for (let p = 1; p <= pages; p++) { doc.setPage(p); put('Preguntón', M, H - 10, 'serif', 12); put(`${p} de ${pages}`, W - M, H - 10, 'sans', 9, { align: 'right', color: '#636363' }) }
  download(doc.output('blob'), r, 'pdf')
}

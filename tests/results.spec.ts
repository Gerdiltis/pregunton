import { createClient } from '@supabase/supabase-js'
import { statSync } from 'node:fs'
import { expect, fits, login, shot, test } from './app'

test('resultados y descargas con casos límite', async ({ page, app }) => {
  const opts = { auth: { persistSession: false } }, host = createClient(app.url, app.key, opts), guest = createClient(app.url, app.key, opts)
  await host.auth.signInWithPassword(app)
  const call = async (c: typeof host, fn: string, args: object) => { const { data, error } = await c.rpc(fn, args); if (error) throw new Error(`${fn}: ${error.message}`); return data }
  const long = 'Una opción bastante larga que ocupa varias líneas para comprobar que la gráfica y la leyenda no se descolocan'
  const q = (o: object) => ({ id: crypto.randomUUID(), type: 'quiz', seconds: 5, points: 1000, correct: 0, chart: 'bars', ...o })
  const slides = [
    q({ question: '¿Cuánto es √16 + x², si x = ½ y π ≈ 3,14? Añade ñ, ç y «comillas»', options: ['H₂O', '4,25', '±4', '😀 Ninguna'], correct: 1, chart: 'donut' }),
    q({ question: `¿${'Pregunta larguísima sobre la célula y sus partes '.repeat(5)}?`, options: Array.from({ length: 6 }, (_, i) => `${i + 1}. ${long}`), chart: 'columns' }),
    q({ question: '¿Seis opciones en anillo?', options: ['Uno', 'Dos', 'Tres', 'Cuatro', 'Cinco', long], type: 'poll', correct: null, chart: 'donut' }),
    q({ question: '¿Nadie respondió?', options: ['Sí', 'No'], chart: 'donut' }),
    q({ question: '¿Barras con textos largos?', options: Array.from({ length: 6 }, (_, i) => `${i + 1}. ${long}`), correct: 5 }),
  ]
  const name = `Ciencias: 1.º A/B ${Date.now()}`, pid = await call(host, 'create_presentation', { p_name: name })
  await login(page, app); await expect(page.getByText(name)).toBeVisible()
  const row = page.getByRole('listitem').filter({ hasText: name })
  await row.getByRole('link', { name: 'Resultados' }).click(); await expect(page.getByText('Todavía no hay sesiones terminadas')).toBeVisible()

  await call(host, 'save_presentation', { p_id: pid, p_name: name, p_slides: slides })
  const sid = await call(host, 'start_session', { p_presentation: pid })
  const { data: pres } = await host.from('presentations').select('join_code').eq('id', pid).single()
  const nicks = ['=1+1', '😀 Zoë', 'Íñigo\u0001 & <b>', ...Array.from({ length: 27 }, (_, i) => `Alumno ${i}`)], tokens: string[] = []
  for (const n of nicks) { const t = crypto.randomUUID(); await call(guest, 'join_session', { p_code: pres!.join_code, p_nickname: n, p_token: t }); tokens.push(t) }
  let v = 1
  for (const [k, s] of slides.entries()) {
    let st; do { st = await call(host, 'advance_session', { p_session: sid, p_version: v }); v = st.version } while (st.phase !== 'question')
    if (k !== 3) {
      await page.waitForTimeout(Date.parse(st.starts_at) - Date.parse(st.server_now) + 300)
      await Promise.all(tokens.slice(k).map((t, i) => call(guest, 'submit_answer', { p_token: t, p_slide: s.id, p_choice: (i * i) % s.options.length })))
    }
    v = (await call(host, 'advance_session', { p_session: sid, p_version: v })).version
  }
  await call(host, 'advance_session', { p_session: sid, p_version: v, p_end: true })
  // Editar después no debe cambiar lo ya respondido.
  await call(host, 'save_presentation', { p_id: pid, p_name: name, p_slides: [slides[2]] })

  await page.setViewportSize({ width: 1280, height: 900 }); await page.reload()
  await expect(page.getByRole('listitem', { name: /^Resultado/ })).toHaveCount(5); await expect(page.getByRole('row')).toHaveCount(31)
  await page.screenshot({ path: 'test-results/shots/resultados-pagina.png', fullPage: true })
  for (const kind of ['Excel', 'PDF']) {
    const wait = page.waitForEvent('download'); await page.getByRole('button', { name: `Descargar ${kind}` }).click()
    const d = await wait, ext = kind === 'PDF' ? 'pdf' : 'xlsx'
    expect(d.suggestedFilename()).toMatch(new RegExp(`^Ciencias 1\\.º A B \\d+ - \\d{4}-\\d\\d-\\d\\d\\.${ext}$`))
    await d.saveAs(`test-results/files/resultados.${ext}`); expect(statSync(`test-results/files/resultados.${ext}`).size).toBeGreaterThan(5000)
  }
  await expect(page.locator('.error')).toBeEmpty()
  await page.setViewportSize({ width: 390, height: 844 }); await fits(page, 'h1'); await shot(page, 'resultados-movil')
  await page.screenshot({ path: 'test-results/shots/resultados-movil.png', fullPage: true })
  await host.from('presentations').delete().eq('id', pid)
})

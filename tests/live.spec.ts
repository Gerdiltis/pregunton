import { expect, test as base, type Page } from '@playwright/test'
import { spawn } from 'node:child_process'
import { localBackend } from './backend.mjs'

type B = Awaited<ReturnType<typeof localBackend>>
const test = base.extend<object, { app: B & { origin: string } }>({
  app: [async ({}, use, info) => {
    const b = await localBackend(), port = 5200 + info.workerIndex
    const p = spawn('npx', ['vite', '--port', String(port), '--strictPort', '--host', '127.0.0.1'],
      { env: { ...process.env, VITE_SUPABASE_URL: b.url, VITE_SUPABASE_PUBLISHABLE_KEY: b.key }, stdio: 'ignore', detached: true })
    const origin = `http://127.0.0.1:${port}`
    await expect.poll(() => fetch(origin).then(r => r.ok, () => false), { timeout: 20000 }).toBe(true)
    await use({ ...b, origin }); process.kill(-p.pid!)
  }, { scope: 'worker' }],
})

async function login(page: Page, app: B & { origin: string }) {
  await page.goto(`${app.origin}/#/admin`)
  await shot(page, 'acceso')
  await page.getByLabel('Email').fill(app.email); await page.getByLabel('Contraseña').fill(app.password)
  await page.getByRole('button', { name: 'Entrar' }).click()
}
async function create(page: Page, name: string) {
  await page.getByRole('button', { name: 'Crear presentación' }).click()
  await page.getByLabel('Nombre').fill(name)
  await page.getByRole('button', { name: 'Crear', exact: true }).click()
}
async function fill(page: Page, n: number, q: string, opts: string[], correct?: string) {
  const s = page.getByRole('listitem', { name: `Pregunta ${n}` })
  await s.getByLabel('Pregunta', { exact: true }).fill(q)
  for (const [i, o] of opts.entries()) await s.getByLabel(`Opción ${'ABCDEF'[i]}`, { exact: true }).fill(o)
  if (correct) await s.locator('.option').filter({ has: page.getByLabel(`Opción ${correct}`, { exact: true }) }).getByRole('radio').check()
  await s.getByLabel('Tiempo').selectOption('30')
}
const shot = async (p: Page, n: string) => {
  // Nada puede quedar fuera de la pantalla a lo ancho.
  expect(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${n} se desborda`).toBe(true)
  await p.screenshot({ path: `test-results/shots/${n}.png` })
}
const fits = async (p: Page, sel: string) => {
  const b = (await p.locator(sel).first().boundingBox())!, v = p.viewportSize()!
  expect(b.x >= 0 && b.y >= 0 && b.x + b.width <= v.width && b.y + b.height <= v.height, `${sel} no cabe`).toBe(true)
}

test('clase completa: crear, compartir, jugar, podio y borrar', async ({ page, browser, app }) => {
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message))
  const name = `Clase ${Date.now()}`
  await page.setViewportSize({ width: 1280, height: 720 })
  await login(page, app); await create(page, name)
  await page.getByRole('button', { name: 'Añadir quiz' }).click()
  await fill(page, 1, '¿Qué planeta es el más grande?', ['Marte', 'Júpiter'], 'B')
  await page.getByRole('button', { name: 'Añadir encuesta' }).click()
  await fill(page, 2, '¿Cómo ha ido la clase?', ['Bien', 'Regular'])
  await expect(page.getByRole('status')).toHaveText('Guardado'); await shot(page, 'editor')
  await page.reload(); await expect(page.getByLabel('Opción B', { exact: true }).first()).toHaveValue('Júpiter')
  await page.getByRole('link', { name: 'Volver al panel' }).click()
  const row = page.getByRole('listitem').filter({ hasText: name })
  await row.getByRole('button', { name: 'Compartir' }).click(); await shot(page, 'compartir')
  const url = (await page.locator('dialog .url').textContent())!
  await page.getByRole('button', { name: 'Cerrar' }).click()

  // El primero llega antes de que se abra la sesión.
  const kids = await Promise.all(['Ana', 'Luis', 'Noa'].map(async nick => {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 } }), p = await c.newPage()
    p.on('pageerror', e => errors.push(e.message)); await p.goto(url); return { nick, c, p }
  }))
  await expect(kids[0].p.getByText('Esperando al profesor')).toBeVisible(); await shot(kids[0].p, 'alumno-espera')
  await row.getByRole('link', { name: 'Presentar' }).click()
  for (const k of kids) { await k.p.getByRole('textbox').fill(k.nick, { timeout: 15000 }); await k.p.getByRole('button', { name: 'Entrar' }).click(); await expect(k.p.getByText('Ya estás dentro')).toBeVisible() }
  await expect(page.locator('.chips li')).toHaveCount(3); await fits(page, '.lobby'); await fits(page, 'footer'); await shot(page, 'sala')
  const [ana, luis, noa] = kids

  await page.getByRole('button', { name: 'Empezar' }).click()
  await expect(ana.p.getByRole('button', { name: 'Júpiter' })).toBeVisible({ timeout: 9000 })
  await fits(page, '.question'); await fits(page, '.answers'); await fits(page, 'footer'); await shot(page, 'pregunta'); await shot(ana.p, 'alumno-pregunta')
  await ana.p.getByRole('button', { name: 'Júpiter' }).click()
  await luis.p.getByRole('button', { name: 'Marte' }).click()
  await expect(luis.p.getByText('Respuesta enviada')).toBeVisible()
  await luis.p.reload(); await expect(luis.p.getByText('Respuesta enviada')).toBeVisible()
  // Noa pierde la red y la recupera a mitad de pregunta.
  await noa.c.setOffline(true); await noa.p.waitForTimeout(1500); await noa.c.setOffline(false)
  await noa.p.getByRole('button', { name: 'Júpiter' }).click()

  await expect(page.getByText('Correcta')).toBeVisible({ timeout: 9000 }); await shot(page, 'resultados')
  await expect(ana.p.getByText('¡Correcta!')).toBeVisible(); await expect(luis.p.getByText('Incorrecta')).toBeVisible()
  await expect(noa.p.getByText('¡Correcta!')).toBeVisible({ timeout: 13000 }); await shot(ana.p, 'alumno-resultado')
  await page.getByRole('button', { name: 'Ver clasificación' }).click()
  await expect(page.locator('.board li').first()).toContainText('Ana'); await expect(page.locator('.board li').last()).toContainText('Luis')
  await page.getByRole('button', { name: 'Siguiente pregunta' }).click()
  for (const k of kids) await k.p.getByRole('button', { name: 'Bien' }).click({ timeout: 14000 })
  await expect(page.getByText('3 · 100 %')).toBeVisible({ timeout: 9000 })
  await page.getByRole('button', { name: 'Ver final' }).click()
  await expect(page.getByText('Podio final')).toBeVisible(); await shot(page, 'podio')
  await expect(ana.p.getByRole('heading', { name: 'Final' })).toBeVisible(); await shot(ana.p, 'alumno-final')
  await ana.p.getByRole('link', { name: 'Ver mis respuestas' }).click()
  await expect(ana.p.locator('.history li')).toHaveCount(2); await shot(ana.p, 'alumno-historial')

  await page.getByRole('link', { name: 'Volver al panel' }).click(); await expect(row).toBeVisible(); await shot(page, 'panel')
  await row.getByRole('button', { name: 'Borrar' }).click()
  await page.getByRole('button', { name: 'Borrar presentación' }).click()
  await expect(row).toHaveCount(0); expect(errors).toEqual([])
})

test('expulsar, sesión nueva con el mismo enlace y cierre sin respuesta', async ({ page, browser, app }) => {
  await login(page, app); await create(page, `Expulsión ${Date.now()}`)
  await page.getByRole('button', { name: 'Añadir verdadero o falso' }).click()
  const s = page.getByRole('listitem', { name: 'Pregunta 1' })
  await s.getByLabel('Pregunta', { exact: true }).fill('El agua hierve a 100 °C al nivel del mar'); await s.getByRole('radio').first().check()
  await s.getByLabel('Tiempo').selectOption('5')
  await page.getByRole('button', { name: 'Presentar' }).click()
  const p = await (await browser.newContext()).newPage()
  await p.goto('http://' + (await page.locator('.lobby .url').textContent())!)
  await p.getByRole('textbox').fill('Troll'); await p.getByRole('button', { name: 'Entrar' }).click(); await expect(p.getByText('Ya estás dentro')).toBeVisible()
  await page.getByRole('button', { name: '1 participante' }).click(); await page.getByRole('button', { name: 'Expulsar a Troll' }).click()
  await expect(p.getByText('El profesor te ha sacado')).toBeVisible({ timeout: 14000 })
  await page.getByRole('button', { name: 'Cerrar', exact: true }).click()
  await p.getByRole('textbox').fill('Eva'); await p.getByRole('button', { name: 'Entrar' }).click()
  await expect(page.locator('.chips')).toContainText('Eva')
  await page.getByRole('button', { name: 'Empezar' }).click()
  await expect(p.getByText('Sin respuesta')).toBeVisible({ timeout: 25000 })
  await page.getByRole('button', { name: 'Ver final' }).click(); await expect(p.getByRole('heading', { name: 'Final' })).toBeVisible({ timeout: 13000 })
  await page.getByRole('button', { name: 'Presentar otra vez' }).click()
  await p.getByRole('button', { name: 'Unirme a la nueva sesión' }).click({ timeout: 12000 })
  await expect(p.getByRole('textbox')).toHaveValue('Eva')
})

test('no presenta preguntas incompletas y rechaza contraseñas erróneas', async ({ page, app }) => {
  await login(page, { ...app, password: 'incorrecta' }); await expect(page.getByRole('alert')).toContainText('no coinciden')
  await login(page, app); await create(page, `Incompleta ${Date.now()}`)
  await page.getByRole('button', { name: 'Añadir quiz' }).click(); await page.getByRole('button', { name: 'Presentar' }).click()
  await expect(page.getByRole('alert')).toContainText('preguntas sin completar')
})

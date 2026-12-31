import { expect, test as base, type Page } from '@playwright/test'
import { spawn } from 'node:child_process'
import { localBackend } from './backend.mjs'

export type B = Awaited<ReturnType<typeof localBackend>>
export const test = base.extend<object, { app: B & { origin: string } }>({
  app: [async ({}, use, info) => {
    const b = await localBackend(), port = 5200 + info.workerIndex
    const p = spawn('npx', ['vite', '--port', String(port), '--strictPort', '--host', '127.0.0.1'],
      { env: { ...process.env, VITE_SUPABASE_URL: b.url, VITE_SUPABASE_PUBLISHABLE_KEY: b.key }, stdio: 'ignore', detached: true })
    const origin = `http://127.0.0.1:${port}`
    await expect.poll(() => fetch(origin).then(r => r.ok, () => false), { timeout: 20000 }).toBe(true)
    await use({ ...b, origin }); process.kill(-p.pid!)
  }, { scope: 'worker' }],
})

export async function login(page: Page, app: B & { origin: string }) {
  await page.goto(`${app.origin}/#/admin`)
  await shot(page, 'acceso')
  await page.getByLabel('Email').fill(app.email); await page.getByLabel('Contraseña').fill(app.password)
  await page.getByRole('button', { name: 'Entrar' }).click()
}
export async function create(page: Page, name: string) {
  await page.getByRole('button', { name: 'Crear presentación' }).click()
  await page.getByLabel('Nombre').fill(name)
  await page.getByRole('button', { name: 'Crear', exact: true }).click()
}
export async function fill(page: Page, n: number, q: string, opts: string[], correct?: string) {
  const s = page.getByRole('listitem', { name: `Pregunta ${n}` })
  await s.getByLabel('Pregunta', { exact: true }).fill(q)
  for (const [i, o] of opts.entries()) await s.getByLabel(`Opción ${'ABCDEF'[i]}`, { exact: true }).fill(o)
  if (correct) await s.locator('.option').filter({ has: page.getByLabel(`Opción ${correct}`, { exact: true }) }).getByRole('radio').check()
  await s.getByLabel('Tiempo').selectOption('30')
}
export const shot = async (p: Page, n: string) => {
  // Nada puede quedar fuera de la pantalla a lo ancho.
  expect(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${n} se desborda`).toBe(true)
  await p.screenshot({ path: `test-results/shots/${n}.png` })
}
export const fits = async (p: Page, sel: string) => {
  const b = (await p.locator(sel).first().boundingBox())!, v = p.viewportSize()!
  expect(b.x >= 0 && b.y >= 0 && b.x + b.width <= v.width && b.y + b.height <= v.height, `${sel} no cabe`).toBe(true)
}

export { expect }

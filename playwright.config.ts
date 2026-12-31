import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: 'tests', testMatch: '*.spec.ts', timeout: 90_000, fullyParallel: true, workers: 3,
  use: { baseURL: 'http://127.0.0.1:4173', channel: 'chrome', screenshot: 'only-on-failure' },
})

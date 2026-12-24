import { defineConfig } from '@playwright/test'

const external = process.env.E2E_BASE_URL
const port = 5174

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: external ?? `http://localhost:${port}`,
    locale: 'fr-FR',
    timezoneId: 'Europe/Paris',
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'mobile-390',
      use: { browserName: 'chromium', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
    },
  ],
  webServer: external
    ? undefined
    : {
        command: `npx vite --port ${port} --strictPort`,
        env: { VITE_MOCK: '1' },
        url: `http://localhost:${port}/login`,
        reuseExistingServer: !process.env.CI,
        timeout: 60_000,
      },
})

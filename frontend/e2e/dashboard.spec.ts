import { expect, test, type Page } from '@playwright/test'

const real = Boolean(process.env.E2E_BASE_URL)
const DESKTOP = { width: 1440, height: 1000 }
const CHARTS = ['Sinistres déclarés par jour', 'Répartition par statut', 'Risque de fraude', 'Estimation IA face au montant accepté']

const yesterday = () => {
  const date = new Date(Date.now() - 86_400_000)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 10)
}

const openClaims = (page: Page) => page.getByRole('region', { name: 'Sinistres ouverts' }).locator('p').first()

async function checkCharts(page: Page) {
  for (const name of CHARTS) {
    const card = page.getByRole('region', { name })
    await expect(card).toBeVisible()
    await card.getByRole('radio', { name: 'Tableau' }).click()
    await expect(card.getByRole('table', { name })).toBeVisible()
    await card.getByRole('radio', { name: 'Graphique' }).click()
  }
}

test.describe('admin dashboard (mock)', () => {
  test.skip(real, 'mock-only')
  test.use({ viewport: DESKTOP, isMobile: false, hasTouch: false })

  for (const theme of ['light', 'dark'] as const) {
    test(`renders every chart with a table view in the ${theme} theme`, async ({ page }) => {
      const errors: string[] = []
      page.on('console', (message) => message.type() === 'error' && errors.push(message.text()))
      await page.emulateMedia({ colorScheme: theme })
      await page.goto('/login')
      await page.evaluate((value) => {
        localStorage.setItem('mock-session', 'admin')
        localStorage.setItem('theme', value)
      }, theme)
      await page.goto('/dashboard')
      if (theme === 'dark') await expect(page.locator('html')).toHaveClass(/dark/)
      else await expect(page.locator('html')).not.toHaveClass(/dark/)
      await expect(openClaims(page)).toHaveText('8')
      await expect(page.locator('.recharts-surface')).toHaveCount(2)
      await checkCharts(page)
      expect(errors).toEqual([])
    })
  }

  test('a new claim bumps the open claims live, without a reload', async ({ page }) => {
    await page.goto('/login')
    await page.evaluate(() => localStorage.setItem('mock-session', 'admin'))
    await page.goto('/dashboard')
    await expect(openClaims(page)).toHaveText('8')
    await page.waitForTimeout(500)
    await page.evaluate(async (incidentDate) => {
      localStorage.setItem('mock-session', 'jean')
      await fetch('/api/v1/claims', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': crypto.randomUUID() },
        body: JSON.stringify({ policyId: 'POL-2026-001', incidentDate, description: 'Choc arrière sur un parking.', claimedAmount: 1500, atFault: false, assessmentId: null }),
      })
      localStorage.setItem('mock-session', 'admin')
    }, yesterday())
    await expect(openClaims(page)).toHaveText('9', { timeout: 2000 })
  })
})

test.describe('admin dashboard (real stack)', () => {
  test.skip(!real, 'needs the real stack')
  test.use({ viewport: DESKTOP, isMobile: false, hasTouch: false })

  test('shows the gateway KPIs and a table view for every chart', async ({ page }) => {
    await page.goto('/login')
    await page.getByLabel('Identifiant').fill('admin')
    await page.getByLabel('Mot de passe', { exact: true }).fill('admin123')
    await page.getByRole('button', { name: 'Se connecter' }).click()
    await expect(page).toHaveURL(/\/dashboard/)
    const kpis = await page.evaluate(async () => (await (await fetch('/api/v1/dashboard/kpis')).json()) as { claims: { countByStatus: Record<string, number> } })
    const open = Object.entries(kpis.claims.countByStatus)
      .filter(([status]) => !['APPROVED', 'REJECTED', 'PAID'].includes(status))
      .reduce((sum, [, count]) => sum + count, 0)
    await expect(openClaims(page)).toHaveText(String(open))
    await checkCharts(page)
  })
})

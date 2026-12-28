import { expect, test, type Browser, type Page } from '@playwright/test'

const real = Boolean(process.env.E2E_BASE_URL)
const DESKTOP = { width: 1366, height: 900 }

const yesterday = () => {
  const date = new Date(Date.now() - 86_400_000)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 10)
}

async function signedInPage(browser: Browser, username: string, password: string, viewport = DESKTOP) {
  const context = await browser.newContext({ viewport, locale: 'fr-FR', timezoneId: 'Europe/Paris' })
  const page = await context.newPage()
  await page.goto('/login')
  await page.getByLabel('Identifiant').fill(username)
  await page.getByLabel('Mot de passe', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Se connecter' }).click()
  await expect(page).not.toHaveURL(/\/login/)
  return page
}

async function createClaimUnderReview(page: Page, marker: string): Promise<string> {
  const claim = await page.evaluate(
    async ({ marker, incidentDate }) => {
      const response = await fetch('/api/v1/claims', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': crypto.randomUUID() },
        body: JSON.stringify({
          policyId: 'POL-2026-001',
          incidentDate,
          description: `Pare-chocs avant enfoncé sur un parking (${marker}).`,
          claimedAmount: 1800,
          atFault: false,
          assessmentId: null,
        }),
      })
      return (await response.json()) as { claimId: string; status: string }
    },
    { marker, incidentDate: yesterday() },
  )
  expect(claim.status).toBe('UNDER_REVIEW')
  return claim.claimId
}

test.describe('adjuster console (mock)', () => {
  test.skip(real, 'mock-only: relies on the seeded queue')
  test.use({ viewport: DESKTOP, isMobile: false, hasTouch: false })

  test.beforeEach(async ({ page }) => {
    await page.goto('/login')
    await page.evaluate(() => localStorage.setItem('mock-session', 'claire'))
  })

  test('processes five claims with only the keyboard', async ({ page }) => {
    await page.goto('/review')
    const rows = page.getByRole('table').getByRole('row')
    await expect(rows).toHaveCount(7)
    await expect(rows.nth(1)).toContainText('CLM-2026-000131')

    await page.keyboard.press('j')
    await page.keyboard.press('k')
    await page.keyboard.press('Enter')
    const plan = [
      { id: 'CLM-2026-000131', key: 'r', text: 'Les photos ne correspondent pas aux circonstances déclarées.' },
      { id: 'CLM-2026-000134', key: 'i', text: 'Pouvez-vous envoyer le devis du garage ?' },
      { id: 'CLM-2026-000101', key: 'a' },
      { id: 'CLM-2026-000138', key: 'a' },
      { id: 'CLM-2026-000140', key: 'a' },
    ]
    for (const step of plan) {
      await expect(page.getByRole('heading', { level: 1, name: step.id })).toBeFocused()
      await page.keyboard.press(step.key)
      const dialog = page.getByRole('dialog')
      await expect(dialog).toBeVisible()
      if (step.text) {
        await page.keyboard.type(step.text)
        await page.keyboard.press('Control+Enter')
      } else {
        await page.keyboard.press('Enter')
      }
      await expect(dialog).toBeHidden()
    }
    await expect(page.getByRole('heading', { level: 1, name: 'CLM-2026-000142' })).toBeVisible()
    await expect(page.locator('[data-sonner-toast]').filter({ hasText: 'Sinistre CLM-2026-000140 accepté.' })).toBeVisible()

    await page.keyboard.press('q')
    await expect(rows).toHaveCount(2)
    await expect(rows.nth(1)).toContainText('CLM-2026-000142')
    await page.getByRole('link', { name: /Décidés/ }).click()
    await expect(page.getByRole('table')).toContainText('CLM-2026-000131')
    await expect(page.getByRole('table')).toContainText('Refusé')
  })

  test('a claim already decided by a colleague rolls back with a toast', async ({ page }) => {
    await page.goto('/review/CLM-2026-000131')
    await expect(page.getByRole('heading', { level: 1, name: 'CLM-2026-000131' })).toBeFocused()
    await expect(page.getByRole('img', { name: 'Photo 1 sur 4 du sinistre CLM-2026-000131' })).toBeVisible()
    await page.evaluate(() => localStorage.setItem('mock-scenario:colleague-decides-next', '1'))
    await page.keyboard.press('a')
    await page.keyboard.press('Enter')
    await expect(page.locator('[data-sonner-toast]').first()).toContainText('déjà été traité par un collègue')
    await page.locator('[data-sonner-toast]').getByRole('button', { name: 'Voir le dossier' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'CLM-2026-000131' })).toBeVisible()
    await expect(page.getByText(/Ce dossier n’est plus à traiter : Accepté par Marc/)).toBeVisible()
    await expect(page.getByRole('button', { name: /Accepter/ })).toBeDisabled()
  })
})

test.describe('adjuster console (real stack)', () => {
  test.skip(!real, 'needs the real stack')

  test('a colleague deciding first gives a 409 that is rolled back with a toast', async ({ browser }) => {
    const customer = await signedInPage(browser, 'jean', 'jean123', { width: 390, height: 844 })
    const claimId = await createClaimUnderReview(customer, `E2E-409-${Date.now()}`)
    const first = await signedInPage(browser, 'claire', 'claire123')
    const second = await signedInPage(browser, 'claire', 'claire123')

    await first.goto('/review')
    await expect(first.getByRole('table')).toContainText(claimId)
    await first.goto(`/review/${claimId}`)
    await expect(first.getByRole('heading', { level: 1, name: claimId })).toBeFocused()
    await first.keyboard.press('a')
    await expect(first.getByRole('dialog')).toBeVisible()

    await second.goto(`/review/${claimId}`)
    await expect(second.getByRole('heading', { level: 1, name: claimId })).toBeFocused()
    await second.keyboard.press('r')
    await second.getByLabel('Motif du refus').fill('Dommage non couvert par le contrat.')
    await second.keyboard.press('Control+Enter')
    await expect(second.locator('[data-sonner-toast]').filter({ hasText: `Sinistre ${claimId} refusé.` })).toBeVisible()

    const conflict = first.waitForResponse((response) => response.url().endsWith(`/claims/${claimId}/transitions`))
    await first.keyboard.press('Enter')
    expect((await conflict).status()).toBe(409)
    await expect(first.locator('[data-sonner-toast]').filter({ hasText: 'déjà été traité par un collègue' })).toBeVisible()
    await first.goto('/review')
    await expect(first.getByRole('table')).not.toContainText(claimId)
    await first.goto(`/review/${claimId}`)
    await expect(first.getByText(/Ce dossier n’est plus à traiter : Refusé/)).toBeVisible()
  })
})

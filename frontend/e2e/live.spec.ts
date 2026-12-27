import { expect, test, type Browser, type Page } from '@playwright/test'

const real = Boolean(process.env.E2E_BASE_URL)

const yesterday = () => {
  const date = new Date(Date.now() - 86_400_000)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 10)
}

async function signedInPage(browser: Browser, username: string, password: string, viewport = { width: 390, height: 844 }) {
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
          description: `Choc à l’arrière sur un parking (${marker}).`,
          claimedAmount: 2000,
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

const transition = (page: Page, claimId: string, action: string, reason: string) =>
  page.evaluate(
    async ({ claimId, action, reason }) => {
      const response = await fetch(`/api/v1/claims/${claimId}/transitions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, reason }),
      })
      return response.status
    },
    { claimId, action, reason },
  )

test.describe('live tracking across two browsers', () => {
  test.skip(!real, 'needs the real stack: each mock tab has its own in-memory data')

  test('approving in the adjuster tab updates the customer tab within 1 s, without a reload', async ({ browser }) => {
    const customer = await signedInPage(browser, 'jean', 'jean123')
    const adjuster = await signedInPage(browser, 'claire', 'claire123', { width: 1280, height: 900 })
    const claimId = await createClaimUnderReview(customer, `E2E-LIVE-${Date.now()}`)

    await customer.goto(`/claims/${claimId}`)
    await expect(customer.getByRole('heading', { level: 1, name: claimId })).toBeVisible()
    await expect(customer.locator('main').getByText('En cours d’examen', { exact: true }).first()).toBeVisible()
    await customer.evaluate(() => ((globalThis as unknown as { marker: string }).marker = 'same-page'))
    await customer.waitForTimeout(500)

    const status = await transition(adjuster, claimId, 'approve', 'Dégâts conformes.')
    const approvedAt = Date.now()
    expect(status).toBe(200)

    await expect(customer.locator('main').getByText('Accepté', { exact: true }).first()).toBeVisible({ timeout: 1000 })
    const delay = Date.now() - approvedAt
    test.info().annotations.push({ type: 'update delay', description: `${delay} ms` })
    expect(delay).toBeLessThan(1000)
    await expect(customer.locator('[data-sonner-toast]').first()).toContainText(`Votre sinistre ${claimId} a été accepté`)
    expect(await customer.evaluate(() => (globalThis as unknown as { marker?: string }).marker)).toBe('same-page')
    await expect(customer.locator('li[aria-current="step"]')).toContainText('Claire, gestionnaire')
  })

  test('a question from the adjuster opens the answer form live, and the answer reaches the adjuster', async ({ browser }) => {
    const customer = await signedInPage(browser, 'jean', 'jean123')
    const adjuster = await signedInPage(browser, 'claire', 'claire123', { width: 1280, height: 900 })
    const claimId = await createClaimUnderReview(customer, `E2E-INFO-${Date.now()}`)
    await customer.goto(`/claims/${claimId}`)
    await expect(customer.getByRole('heading', { level: 1, name: claimId })).toBeVisible()
    await adjuster.goto(`/claims/${claimId}`)
    await expect(adjuster.getByRole('heading', { level: 1, name: claimId })).toBeVisible()
    await customer.waitForTimeout(500)

    expect(await transition(adjuster, claimId, 'request_info', 'Pouvez-vous préciser le lieu exact ?')).toBe(200)
    const form = customer.getByRole('region', { name: 'Le gestionnaire a besoin d’une précision' })
    await expect(form).toBeVisible({ timeout: 2000 })
    await expect(form).toContainText('Claire demande : « Pouvez-vous préciser le lieu exact ? »')

    await form.getByLabel('Votre réponse').fill('Parking du centre commercial, niveau -1.')
    await form.getByRole('button', { name: 'Envoyer ma réponse' }).click()
    await expect(form).toBeHidden()
    await expect(adjuster.locator('main').getByText('En cours d’examen', { exact: true }).first()).toBeVisible({ timeout: 2000 })
    await expect(adjuster.locator('li[aria-current="step"]')).toContainText('Parking du centre commercial, niveau -1.')
  })
})

test.describe('live tracking in one tab (mock)', () => {
  test.skip(real, 'mock-only variant')

  test('a status change pushed by the stream updates the page without a reload', async ({ page }) => {
    await page.goto('/login')
    await page.evaluate(() => localStorage.setItem('mock-session', 'jean'))
    await page.goto('/claims/CLM-2026-000101')
    await expect(page.locator('main').getByText('En cours d’examen', { exact: true }).first()).toBeVisible()
    await page.evaluate(() => ((globalThis as unknown as { marker: string }).marker = 'same-page'))
    await page.waitForTimeout(500)
    await page.evaluate(async () => {
      localStorage.setItem('mock-session', 'claire')
      await fetch('/api/v1/claims/CLM-2026-000101/transitions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'approve', reason: 'Dégâts conformes.' }),
      })
      localStorage.setItem('mock-session', 'jean')
    })
    await expect(page.locator('main').getByText('Accepté', { exact: true }).first()).toBeVisible({ timeout: 1000 })
    await expect(page.locator('[data-sonner-toast]').first()).toContainText('Votre sinistre CLM-2026-000101 a été accepté')
    expect(await page.evaluate(() => (globalThis as unknown as { marker?: string }).marker)).toBe('same-page')
  })
})

import path from 'node:path'

import { expect, test, type Browser, type Page } from '@playwright/test'

const real = Boolean(process.env.E2E_BASE_URL)
const POLICY = 'POL-2026-001'
const DESKTOP = { width: 1366, height: 900 }
const PHONE = { width: 390, height: 844 }

const fixture = (name: string) => path.join(import.meta.dirname, 'fixtures', `${name}.jpg`)

const yesterday = () => {
  const date = new Date(Date.now() - 86_400_000)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 10)
}

async function signIn(page: Page, username: string, password: string) {
  if (!new URL(page.url()).pathname.startsWith('/login')) await page.goto('/login')
  await page.getByLabel('Identifiant').fill(username)
  await page.getByLabel('Mot de passe', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Se connecter' }).click()
  await expect(page).not.toHaveURL(/\/login/)
}

async function signOut(page: Page) {
  await page.getByRole('button', { name: /^Compte de/ }).click()
  await page.getByRole('menuitem', { name: 'Se déconnecter' }).click()
  await expect(page).toHaveURL(/\/login/)
}

const navigate = (page: Page, name: RegExp) => page.getByRole('link', { name }).first().click()

async function newPage(browser: Browser, viewport: { width: number; height: number }) {
  const context = await browser.newContext({ viewport, locale: 'fr-FR', timezoneId: 'Europe/Paris' })
  return context.newPage()
}

async function bonusMalus(page: Page): Promise<number> {
  await navigate(page, /^(Mes )?[Cc]ontrats$/)
  await page.getByRole('link', { name: `Voir le contrat ${POLICY}` }).click()
  const meter = page.getByRole('meter', { name: 'Coefficient bonus-malus' })
  await expect(meter).toBeVisible()
  return Number(await meter.getAttribute('aria-valuenow'))
}

async function declareAtFaultClaim(page: Page, marker: string): Promise<string> {
  await navigate(page, /^Déclarer/)
  await expect(page.getByRole('heading', { name: 'Quel véhicule est concerné ?' })).toBeFocused()
  await page.getByRole('radio', { name: new RegExp(POLICY) }).check()
  await page.getByRole('button', { name: 'Continuer' }).click()

  await expect(page.getByRole('heading', { name: 'Que s’est-il passé ?' })).toBeFocused()
  await page.getByLabel('Date de l’accident').fill(yesterday())
  await page.getByRole('radio', { name: 'Oui' }).check()
  await page.getByLabel('Décrivez l’accident').fill(`Pare-chocs avant enfoncé contre un poteau en reculant sur un parking (${marker}).`)
  await page.getByRole('button', { name: 'Continuer' }).click()

  await expect(page.getByRole('heading', { name: 'Ajoutez des photos' })).toBeFocused()
  const inputs = page.locator('input[type=file]')
  await inputs.nth(0).setInputFiles(fixture('front'))
  await inputs.nth(2).setInputFiles(fixture('side'))
  await expect(page.getByText('Analyse terminée.')).toBeVisible({ timeout: 30_000 })
  await page.getByRole('button', { name: 'Continuer' }).click()

  await expect(page.getByRole('heading', { name: 'Vérifiez et envoyez' })).toBeFocused()
  await page.getByLabel('Montant réclamé (€)').fill('1800')
  await page.getByRole('button', { name: 'Envoyer ma déclaration' }).click()
  await expect(page.getByRole('heading', { name: 'Déclaration envoyée' })).toBeFocused({ timeout: 30_000 })
  const text = await page.getByText(/Numéro de sinistre : CLM-\d{4}-\d+/).textContent()
  return /CLM-\d{4}-\d+/.exec(text ?? '')![0]
}

async function openClaim(page: Page, claimId: string) {
  await navigate(page, /^(Mes )?[Ss]inistres$/)
  await page.getByRole('link', { name: claimId }).first().click()
  await expect(page.getByRole('heading', { level: 1, name: claimId })).toBeVisible()
}

async function approveFromConsole(page: Page, claimId: string) {
  await navigate(page, /^File des sinistres$/)
  await page.getByRole('table').getByRole('link', { name: claimId }).click()
  await expect(page.getByRole('heading', { level: 1, name: claimId })).toBeFocused()
  await expect(page.getByRole('region', { name: 'Analyse automatique' })).toContainText('Recommandation')
  await expect(page.getByRole('img', { name: `Photo 1 sur 2 du sinistre ${claimId}` })).toBeVisible()
  await page.keyboard.press('a')
  await expect(page.getByRole('dialog', { name: `Accepter le sinistre ${claimId} ?` })).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(page.locator('[data-sonner-toast]').filter({ hasText: `Sinistre ${claimId} accepté.` })).toBeVisible()
}

test.describe('golden path', () => {
  test('declare with 2 photos, adjuster approves, customer sees it live, bonus-malus rises', async ({ browser, page }) => {
    test.setTimeout(90_000)
    const marker = `GOLDEN-${Date.now()}`

    if (real) {
      const customer = await newPage(browser, PHONE)
      await signIn(customer, 'jean', 'jean123')
      const before = await bonusMalus(customer)
      const claimId = await declareAtFaultClaim(customer, marker)
      await openClaim(customer, claimId)
      await expect(customer.locator('main').getByText('En cours d’examen', { exact: true }).first()).toBeVisible()
      await customer.evaluate(() => ((globalThis as unknown as { marker: string }).marker = 'same-page'))

      const adjuster = await newPage(browser, DESKTOP)
      await signIn(adjuster, 'claire', 'claire123')
      await approveFromConsole(adjuster, claimId)

      await expect(customer.locator('main').getByText('Accepté', { exact: true }).first()).toBeVisible({ timeout: 2000 })
      await expect(customer.locator('[data-sonner-toast]').first()).toContainText(`Votre sinistre ${claimId} a été accepté`)
      expect(await customer.evaluate(() => (globalThis as unknown as { marker?: string }).marker)).toBe('same-page')

      await expect.poll(() => bonusMalus(customer), { timeout: 15_000 }).toBe(Math.floor(before * 125 + 1e-9) / 100)
      await expect(customer).toHaveURL(new RegExp(`/policies/${POLICY}$`))
      await expect(customer.getByText(`après le sinistre ${claimId}`)).toBeVisible()
      return
    }

    await page.setViewportSize(PHONE)
    await page.goto('/login')
    await signIn(page, 'jean', 'jean123')
    const before = await bonusMalus(page)
    const claimId = await declareAtFaultClaim(page, marker)
    await signOut(page)

    await page.setViewportSize(DESKTOP)
    await signIn(page, 'claire', 'claire123')
    await approveFromConsole(page, claimId)
    await signOut(page)

    await page.setViewportSize(PHONE)
    await signIn(page, 'jean', 'jean123')
    await openClaim(page, claimId)
    await expect(page.locator('main').getByText('Accepté', { exact: true }).first()).toBeVisible()
    expect(await bonusMalus(page)).toBe(Math.floor(before * 125 + 1e-9) / 100)
    await expect(page.getByText(`après le sinistre ${claimId}`)).toBeVisible()
  })
})

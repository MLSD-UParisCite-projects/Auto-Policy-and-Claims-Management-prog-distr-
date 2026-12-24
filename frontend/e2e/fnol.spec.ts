import path from 'node:path'

import { expect, test, type Page } from '@playwright/test'

const fixture = (name: string) => path.join(import.meta.dirname, 'fixtures', `${name}.jpg`)

const yesterday = () => {
  const date = new Date(Date.now() - 86_400_000)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 10)
}

async function signInAsJean(page: Page) {
  await page.goto('/claims/new')
  await expect(page).toHaveURL(/\/login\?next=/)
  await page.getByRole('button', { name: /Jean/ }).click()
  await page.getByRole('button', { name: 'Se connecter' }).click()
  await expect(page).toHaveURL(/\/claims\/new$/)
}

async function claimsWith(page: Page, marker: string): Promise<{ claimId: string }[]> {
  const claims = (await page.evaluate(() => fetch('/api/v1/claims').then((response) => response.json()))) as {
    claimId: string
    description: string
  }[]
  return claims.filter((claim) => claim.description.includes(marker))
}

test('a customer declares a claim on a phone, and a double submit creates one claim', async ({ page }) => {
  const marker = `E2E-${Date.now()}`
  await signInAsJean(page)

  await expect(page.getByRole('heading', { name: 'Quel véhicule est concerné ?' })).toBeFocused()
  await expect(page.getByText('Étape 1 sur 4')).toBeVisible()
  await page.getByRole('button', { name: 'Continuer' }).click()

  await expect(page.getByRole('heading', { name: 'Que s’est-il passé ?' })).toBeFocused()
  await page.getByRole('button', { name: 'Continuer' }).click()
  await expect(page.getByText('Indiquez la date de l’accident.')).toBeVisible()
  await expect(page.getByLabel('Date de l’accident')).toBeFocused()

  await page.getByLabel('Date de l’accident').fill(yesterday())
  await page.getByLabel('Heure (facultatif)').fill('08:45')
  await page.getByRole('radio', { name: 'Non' }).check()
  await page.getByRole('button', { name: 'Où ?' }).click()
  await page.keyboard.type(`parking de la gare. Rayure légère sur la portière arrière en manoeuvrant (${marker}).`)
  await page.getByRole('button', { name: 'Continuer' }).click()

  await expect(page.getByRole('heading', { name: 'Ajoutez des photos' })).toBeFocused()
  const inputs = page.locator('input[type=file]')
  await inputs.nth(0).setInputFiles(fixture('front'))
  await inputs.nth(1).setInputFiles(fixture('rear'))
  await inputs.nth(3).setInputFiles(fixture('closeup'))
  for (const angle of ['Avant', 'Arrière', 'Gros plan']) {
    await expect(page.getByRole('img', { name: angle })).toBeVisible()
  }
  await expect(page.getByText('Analyse terminée.')).toBeVisible({ timeout: 30_000 })
  await page.getByRole('button', { name: 'Continuer' }).click()

  await expect(page.getByRole('heading', { name: 'Vérifiez et envoyez' })).toBeFocused()
  await expect(page.getByText(/Estimation : .+ – .+/)).toBeVisible()
  await expect(page.getByText('Estimation seulement. Un gestionnaire confirme le montant.')).toBeVisible()
  await expect(page.getByLabel('Montant réclamé (€)')).not.toHaveValue('')
  await page.getByLabel('Montant réclamé (€)').fill('380')

  const claimPosts: string[] = []
  page.on('request', (request) => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/v1/claims') {
      claimPosts.push(request.headers()['idempotency-key'] ?? '')
    }
  })
  await page.getByRole('button', { name: 'Envoyer ma déclaration' }).dblclick()

  await expect(page.getByRole('heading', { name: 'Déclaration envoyée' })).toBeFocused({ timeout: 30_000 })
  await expect(page.getByText(/Numéro de sinistre : CLM-\d{4}-\d+/)).toBeVisible()
  expect(new Set(claimPosts).size).toBe(1)
  expect(await claimsWith(page, marker)).toHaveLength(1)
  expect(await page.evaluate(() => localStorage.getItem('fnol-draft'))).toBeNull()
})

test('replaying the same request with the same Idempotency-Key returns the same claim', async ({ page }) => {
  const marker = `E2E-REPLAY-${Date.now()}`
  await signInAsJean(page)
  const results = await page.evaluate(
    async ({ marker, incidentDate }) => {
      const body = JSON.stringify({
        policyId: 'POL-2026-001',
        incidentDate,
        description: `Rétroviseur cassé sur un parking (${marker}).`,
        claimedAmount: 150,
        atFault: false,
        assessmentId: null,
      })
      const key = crypto.randomUUID()
      const send = () =>
        fetch('/api/v1/claims', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
          body,
        }).then(async (response) => ({ status: response.status, claimId: ((await response.json()) as { claimId: string }).claimId }))
      const parallel = await Promise.all([send(), send()])
      const later = await send()
      return [...parallel, later]
    },
    { marker, incidentDate: yesterday() },
  )
  expect(results.every((result) => result.status === 201 || result.status === 200)).toBe(true)
  expect(new Set(results.map((result) => result.claimId)).size).toBe(1)
  expect(await claimsWith(page, marker)).toHaveLength(1)
})

async function fillWizard(page: Page, marker: string) {
  await page.getByRole('button', { name: 'Continuer' }).click()
  await page.getByLabel('Date de l’accident').fill(yesterday())
  await page.getByRole('radio', { name: 'Non' }).check()
  await page.getByLabel('Décrivez l’accident', { exact: true }).fill(`Rayure légère sur la portière arrière (${marker}).`)
  await page.getByRole('button', { name: 'Continuer' }).click()
  await page.locator('input[type=file]').nth(1).setInputFiles(fixture('rear'))
  await expect(page.getByText('Analyse terminée.')).toBeVisible({ timeout: 30_000 })
  await page.getByRole('button', { name: 'Continuer' }).click()
  await expect(page.getByText(/Estimation : .+ – .+/)).toBeVisible()
}

function recordClaimPosts(page: Page) {
  const posts: { key: string; body: string }[] = []
  page.on('request', (request) => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/v1/claims') {
      posts.push({ key: request.headers()['idempotency-key'] ?? '', body: request.postData() ?? '' })
    }
  })
  return posts
}

test.describe('mock scenarios', () => {
  test.skip(Boolean(process.env.E2E_BASE_URL), 'uses an MSW scenario')

  test('a failed submit is retried with the same body and the same Idempotency-Key', async ({ page }) => {
    const marker = `E2E-RETRY-${Date.now()}`
    await signInAsJean(page)
    await fillWizard(page, marker)
    const posts = recordClaimPosts(page)
    await page.evaluate(() => localStorage.setItem('mock-scenario:fail-next-claim', '1'))
    await page.getByRole('button', { name: 'Envoyer ma déclaration' }).click()
    await expect(page.getByRole('alert')).toContainText('Le service des sinistres ne répond pas.')
    await expect(page.getByText('Vous pouvez réessayer sans risque')).toBeVisible()
    await page.getByRole('button', { name: 'Envoyer ma déclaration' }).click()
    await expect(page.getByRole('heading', { name: 'Déclaration envoyée' })).toBeVisible()
    expect(posts).toHaveLength(2)
    expect(posts[1]).toEqual(posts[0])
    expect(await claimsWith(page, marker)).toHaveLength(1)
  })

  test('changing the claim after a failure uses a new key', async ({ page }) => {
    const marker = `E2E-CHANGE-${Date.now()}`
    await signInAsJean(page)
    await fillWizard(page, marker)
    const posts = recordClaimPosts(page)
    await page.evaluate(() => localStorage.setItem('mock-scenario:fail-next-claim', '1'))
    await page.getByRole('button', { name: 'Envoyer ma déclaration' }).click()
    await expect(page.getByRole('alert')).toBeVisible()
    await page.getByLabel('Montant réclamé (€)').fill('250')
    await page.getByRole('button', { name: 'Envoyer ma déclaration' }).click()
    await expect(page.getByRole('heading', { name: 'Déclaration envoyée' })).toBeVisible()
    expect(posts).toHaveLength(2)
    expect(posts[1].key).not.toBe(posts[0].key)
    expect(JSON.parse(posts[1].body).claimedAmount).toBe(250)
  })

  test('the AI pre-assessment fills the amount and explains the payout', async ({ page }) => {
    await signInAsJean(page)
    await fillWizard(page, `E2E-AI-${Date.now()}`)
    await expect(page.getByText(/Estimation\s:\s390,00\s€\s–\s1\s020,00\s€/)).toBeVisible()
    await expect(page.getByLabel('Montant réclamé (€)')).toHaveValue('705')
    await expect(page.getByText(/Indemnisation estimée/)).toBeVisible()
    await expect(page.getByRole('region', { name: 'Pré-évaluation automatique' }).getByRole('listitem')).toHaveText([
      'Pare-chocs arrière',
      'Feu arrière',
      'Portière gauche',
    ])
  })
})

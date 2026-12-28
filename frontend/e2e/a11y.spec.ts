import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

const real = Boolean(process.env.E2E_BASE_URL)

type User = 'jean' | 'claire' | 'admin' | null

interface Screen {
  name: string
  user: User
  path: string
  ready: (page: Page) => Promise<unknown>
  act?: (page: Page) => Promise<unknown>
}

const heading = (name: string | RegExp) => (page: Page) => expect(page.getByRole('heading', { level: 1, name })).toBeVisible()

const SCREENS: Screen[] = [
  { name: 'login', user: null, path: '/login', ready: heading('Connexion') },
  { name: 'customer home', user: 'jean', path: '/home', ready: heading(/Bonjour/) },
  { name: 'customer policies', user: 'jean', path: '/policies', ready: heading('Mes contrats') },
  { name: 'policy detail', user: 'jean', path: '/policies/POL-2026-001', ready: (page) => expect(page.getByRole('meter').first()).toBeVisible() },
  { name: 'quote simulator', user: 'jean', path: '/quote', ready: heading(/tarif/i) },
  { name: 'customer claims', user: 'jean', path: '/claims', ready: heading('Mes sinistres') },
  {
    name: 'claim detail with a question',
    user: 'jean',
    path: '/claims/CLM-2026-000112',
    ready: (page) => expect(page.getByRole('region', { name: 'Le gestionnaire a besoin d’une précision' })).toBeVisible(),
  },
  { name: 'claim wizard, step 1', user: 'jean', path: '/claims/new', ready: (page) => expect(page.getByRole('heading', { name: 'Quel véhicule est concerné ?' })).toBeVisible() },
  {
    name: 'claim wizard, step 2 with errors',
    user: 'jean',
    path: '/claims/new',
    ready: (page) => expect(page.getByRole('heading', { name: 'Quel véhicule est concerné ?' })).toBeVisible(),
    act: async (page) => {
      await page.getByRole('button', { name: 'Continuer' }).click()
      await page.getByRole('button', { name: 'Continuer' }).click()
      await expect(page.getByText('Indiquez la date de l’accident.')).toBeVisible()
    },
  },
  { name: 'forbidden', user: 'jean', path: '/review', ready: heading(/accès/i) },
  { name: 'not found', user: 'jean', path: '/nowhere', ready: heading('Page introuvable') },
  { name: 'review queue', user: 'claire', path: '/review', ready: (page) => expect(page.getByRole('table')).toBeVisible() },
  {
    name: 'decision workspace',
    user: 'claire',
    path: '/review/CLM-2026-000131',
    ready: (page) => expect(page.getByRole('region', { name: 'Analyse automatique' })).toBeVisible(),
  },
  {
    name: 'reject dialog',
    user: 'claire',
    path: '/review/CLM-2026-000131',
    ready: (page) => expect(page.getByRole('heading', { level: 1, name: 'CLM-2026-000131' })).toBeFocused(),
    act: async (page) => {
      await page.keyboard.press('r')
      await expect(page.getByRole('dialog')).toBeVisible()
    },
  },
  {
    name: 'shortcuts dialog',
    user: 'claire',
    path: '/review',
    ready: (page) => expect(page.getByRole('table')).toBeVisible(),
    act: async (page) => {
      await page.keyboard.press('?')
      await expect(page.getByRole('dialog', { name: 'Raccourcis clavier' })).toBeVisible()
    },
  },
  { name: 'dashboard', user: 'admin', path: '/dashboard', ready: (page) => expect(page.getByRole('region', { name: 'Sinistres ouverts' })).toBeVisible() },
  { name: 'admin policies', user: 'admin', path: '/policies', ready: (page) => expect(page.getByRole('table')).toBeVisible() },
  { name: 'admin claims', user: 'admin', path: '/claims', ready: heading('Sinistres') },
  { name: 'settings', user: 'admin', path: '/settings', ready: heading('Paramètres') },
]

async function audit(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze()
  const blocking = results.violations.filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
  return blocking.map((violation) => ({
    rule: violation.id,
    impact: violation.impact,
    help: violation.help,
    targets: violation.nodes.slice(0, 5).map((node) => node.target.join(' ')),
  }))
}

test.describe('accessibility (axe, WCAG 2.2 AA)', () => {
  test.skip(real, 'runs on the mock data')

  for (const theme of ['light', 'dark'] as const) {
    for (const viewport of [
      { label: 'phone', size: { width: 390, height: 844 } },
      { label: 'desktop', size: { width: 1366, height: 900 } },
    ]) {
      for (const screen of SCREENS) {
        test(`${screen.name} · ${theme} · ${viewport.label}`, async ({ page }) => {
          await page.setViewportSize(viewport.size)
          await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' })
          await page.goto('/login')
          await page.evaluate(
            ({ user, theme }) => {
              localStorage.setItem('theme', theme)
              if (user) localStorage.setItem('mock-session', user)
              else localStorage.removeItem('mock-session')
            },
            { user: screen.user, theme },
          )
          await page.goto(screen.path)
          await screen.ready(page)
          await screen.act?.(page)
          await page.waitForTimeout(150)
          expect(await audit(page)).toEqual([])
        })
      }
    }
  }
})

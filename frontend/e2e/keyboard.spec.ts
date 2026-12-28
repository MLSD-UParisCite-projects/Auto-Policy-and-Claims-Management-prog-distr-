import { expect, test, type Page } from '@playwright/test'

const real = Boolean(process.env.E2E_BASE_URL)

const PAGES: { user: string; path: string }[] = [
  { user: 'jean', path: '/home' },
  { user: 'jean', path: '/policies/POL-2026-001' },
  { user: 'jean', path: '/quote' },
  { user: 'jean', path: '/claims/new' },
  { user: 'jean', path: '/claims/CLM-2026-000112' },
  { user: 'claire', path: '/review' },
  { user: 'claire', path: '/review/CLM-2026-000131' },
  { user: 'admin', path: '/dashboard' },
]

interface Stop {
  tag: string
  name: string
  visible: boolean
  indicator: boolean
}

async function tabStops(page: Page, count: number): Promise<Stop[]> {
  const stops: Stop[] = []
  for (let index = 0; index < count; index += 1) {
    await page.keyboard.press('Tab')
    stops.push(
      await page.evaluate(() => {
        const element = document.activeElement as HTMLElement | null
        if (!element || element === document.body) return { tag: 'body', name: '', visible: true, indicator: true }
        const style = getComputedStyle(element)
        const after = getComputedStyle(element, '::after')
        const box = element.getBoundingClientRect()
        const ring = (value: string) => value !== 'none' && value !== ''
        return {
          tag: element.tagName.toLowerCase(),
          name: (element.getAttribute('aria-label') ?? element.textContent ?? '').trim().slice(0, 40),
          visible: box.width > 0 && box.height > 0 && style.visibility !== 'hidden',
          indicator:
            (style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0) ||
            ring(style.boxShadow) ||
            ring(after.boxShadow) ||
            Boolean(element.closest('[class*="focus-within:ring"]')),
        }
      }),
    )
  }
  return stops
}

test.describe('keyboard: every tab stop is visible and shows focus', () => {
  test.skip(real, 'runs on the mock data')
  test.use({ viewport: { width: 1366, height: 900 }, isMobile: false, hasTouch: false })

  for (const { user, path } of PAGES) {
    test(`${path} as ${user}`, async ({ page }) => {
      await page.goto('/login')
      await page.evaluate((name) => localStorage.setItem('mock-session', name), user)
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await page.waitForTimeout(300)
      const stops = await tabStops(page, 30)
      const broken = stops.filter((stop) => !stop.visible || !stop.indicator)
      expect(broken).toEqual([])
    })
  }
})

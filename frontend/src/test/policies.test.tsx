import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay, http, HttpResponse } from 'msw'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

import { replacementFor, withDefaults } from '@/features/policies/policy'
import { explainPremium } from '@/features/policies/use-quote'
import { signInMock, signOutMock } from '@/mocks/auth'
import { resetMockPolicies, SEED_POLICIES } from '@/mocks/policies'
import { computeQuote } from '@/mocks/pricing'

import { renderApp, server } from './render'

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => {
  server.resetHandlers()
  resetMockPolicies()
  signOutMock()
})
afterAll(() => server.close())

const problem = (status: number, detail: string) =>
  HttpResponse.json(
    { type: 'about:blank', title: 'Error', status, detail },
    { status, headers: { 'content-type': 'application/problem+json' } },
  )
const pending = async () => {
  await delay('infinite')
  return HttpResponse.json({})
}
const WAIT = { timeout: 3000 }
const spaces = { normalizer: (text: string) => text.replace(/\s/g, ' ').trim() }
const flat = (text: string | null) => (text ?? '').replace(/\s/g, ' ')

describe('customer home', () => {
  it('shows the active policy, the declare call to action and open claims', async () => {
    signInMock('jean')
    renderApp('/home')
    const card = (await screen.findByText('Votre contrat', {}, WAIT)).closest('article')!
    expect(within(card).getByRole('heading', { name: 'Peugeot 208' })).toBeInTheDocument()
    expect(within(card).getByText('AB-123-CD · Tous risques')).toBeInTheDocument()
    expect(within(card).getByText(/Malus de 6/)).toBeInTheDocument()
    expect(within(card).getByRole('link', { name: /Voir le contrat/ })).toHaveAttribute('href', '/policies/POL-2026-001')
    const callToAction = screen.getByRole('region', { name: 'Un accident ?' })
    expect(within(callToAction).getByRole('link', { name: 'Déclarer un sinistre' })).toHaveAttribute('href', '/claims/new')
    expect(await screen.findAllByRole('article', {}, WAIT)).not.toHaveLength(0)
  })

  it('shows skeletons while loading', async () => {
    signInMock('jean')
    server.use(http.get('*/api/v1/policies', pending), http.get('*/api/v1/claims', pending))
    renderApp('/home')
    await screen.findByRole('heading', { level: 1, name: 'Bonjour Jean' }, WAIT)
    expect(document.querySelectorAll('[data-slot="skeleton"], .animate-pulse').length).toBeGreaterThan(0)
    expect(screen.queryByText('Votre contrat')).not.toBeInTheDocument()
  })

  it('offers a quote when there is no active policy and says when no claim is open', async () => {
    signInMock('jean')
    server.use(
      http.get('*/api/v1/policies', () => HttpResponse.json({ items: [], total: 0, page: 1, size: 20 })),
      http.get('*/api/v1/claims', () => HttpResponse.json([])),
    )
    renderApp('/home')
    expect(await screen.findByText('Vous n’avez pas de contrat actif.', {}, WAIT)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Simuler un tarif' })).toHaveAttribute('href', '/quote')
    expect(await screen.findByText('Aucun sinistre en cours.', {}, WAIT)).toBeInTheDocument()
  })

  it('shows the server message and a retry button when policies fail', async () => {
    signInMock('jean')
    server.use(http.get('*/api/v1/policies', () => problem(503, 'Le service des contrats est indisponible.')))
    renderApp('/home')
    expect(await screen.findByText('Le service des contrats est indisponible.', {}, WAIT)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Réessayer' })).toBeInTheDocument()
  })
})

describe('policies list', () => {
  it('shows customers their own policies as cards linking to the detail', async () => {
    signInMock('jean')
    renderApp('/policies')
    const link = await screen.findByRole('link', { name: 'Voir le contrat POL-2026-001' }, WAIT)
    expect(link).toHaveAttribute('href', '/policies/POL-2026-001')
    expect(screen.getByRole('link', { name: 'Voir le contrat POL-2025-014' })).toBeInTheDocument()
    expect(screen.queryByText('POL-2026-002')).not.toBeInTheDocument()
  })

  it('shows admins every policy in a table', async () => {
    signInMock('admin')
    renderApp('/policies')
    expect(await screen.findByRole('link', { name: 'POL-2026-003' }, WAIT)).toHaveAttribute('href', '/policies/POL-2026-003')
    expect(screen.getAllByRole('row')).toHaveLength(21)
    expect(screen.getByText(`Page 1 sur 3 · ${SEED_POLICIES.length} contrats`)).toBeInTheDocument()
    await userEvent.setup().click(screen.getByRole('link', { name: /Suivante/ }))
    expect(await screen.findByRole('link', { name: 'POL-2026-120' }, WAIT)).toBeInTheDocument()
  })

  it('shows skeleton rows while loading', async () => {
    signInMock('admin')
    server.use(http.get('*/api/v1/policies', pending))
    renderApp('/policies')
    await screen.findByRole('heading', { level: 1, name: 'Contrats' }, WAIT)
    expect(screen.getAllByRole('row').length).toBeGreaterThan(1)
    expect(screen.getByRole('table').closest('[aria-busy]')).toHaveAttribute('aria-busy', 'true')
  })

  it('shows an empty state with a next action', async () => {
    signInMock('jean')
    server.use(http.get('*/api/v1/policies', () => HttpResponse.json({ items: [], total: 0, page: 1, size: 20 })))
    renderApp('/policies')
    expect(await screen.findByText(/Aucun contrat pour le moment/, {}, WAIT)).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: /Simuler un tarif/ }).length).toBeGreaterThan(0)
  })

  it('shows an error with retry', async () => {
    signInMock('admin')
    server.use(http.get('*/api/v1/policies', () => problem(500, 'Erreur interne.')))
    renderApp('/policies')
    expect(await screen.findByText('Erreur interne.', {}, WAIT)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Réessayer' })).toBeInTheDocument()
  })
})

describe('policy detail', () => {
  it('shows coverage, validity, the bonus-malus gauge with history and the premium breakdown', async () => {
    signInMock('jean')
    renderApp('/policies/POL-2026-001')
    expect(await screen.findByRole('heading', { level: 1, name: 'Peugeot 208' }, WAIT)).toBeInTheDocument()
    const coverage = screen.getByRole('region', { name: 'Garanties' })
    expect(within(coverage).getByText('25 000,00 €', spaces)).toBeInTheDocument()
    expect(within(coverage).getByText('300,00 €', spaces)).toBeInTheDocument()
    const gauge = screen.getByRole('meter', { name: 'Coefficient bonus-malus' })
    expect(gauge).toHaveAttribute('aria-valuenow', '1.06')
    expect(flat(gauge.getAttribute('aria-valuetext'))).toBe('1,06, Malus de 6 %')
    expect(screen.getByRole('progressbar', { name: 'Période de validité' })).toHaveAttribute('aria-valuetext')
    expect(await screen.findByText('↑ 25 % le 22/12/2026', spaces, WAIT)).toBeInTheDocument()
    expect(screen.getByText('après le sinistre CLM-2026-000001')).toBeInTheDocument()
    const breakdown = screen.getByRole('heading', { name: 'Pourquoi ce prix' }).closest('section')!
    await within(breakdown).findByText('Âge du conducteur', {}, WAIT)
    expect(flat(within(breakdown).getByText('Prime annuelle').nextElementSibling!.textContent)).toBe('550,00 €')
  })

  it('shows a skeleton while loading', async () => {
    signInMock('jean')
    server.use(http.get('*/api/v1/policies/:policyId', pending))
    renderApp('/policies/POL-2026-001')
    await screen.findByRole('link', { name: 'Tous les contrats' }, WAIT)
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull()
  })

  it('says when a policy does not exist', async () => {
    signInMock('jean')
    renderApp('/policies/POL-2026-002')
    expect(await screen.findByText('Ce contrat n’existe pas ou ne vous est pas accessible.', {}, WAIT)).toBeInTheDocument()
  })

  it('shows an error with retry and recovers', async () => {
    signInMock('jean')
    let calls = 0
    server.use(
      http.get('*/api/v1/policies/:policyId', () => {
        calls += 1
        return calls === 1 ? problem(503, 'Service indisponible.') : HttpResponse.json(SEED_POLICIES[0])
      }),
    )
    renderApp('/policies/POL-2026-001')
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Réessayer' }, WAIT))
    expect(await screen.findByRole('heading', { level: 1, name: 'Peugeot 208' }, WAIT)).toBeInTheDocument()
  })

  it('explains when the breakdown cannot be computed and when there is no history', async () => {
    signInMock('jean')
    server.use(
      http.get('*/api/v1/policies/:policyId', () => HttpResponse.json({ ...SEED_POLICIES[0], vehicleValue: null })),
      http.get('*/api/v1/policies/:policyId/history', () => HttpResponse.json([])),
    )
    renderApp('/policies/POL-2026-001')
    expect(await screen.findByText(/Il manque la valeur ou l’année du véhicule/, {}, WAIT)).toBeInTheDocument()
    expect(await screen.findByText('Aucun changement depuis la souscription.', {}, WAIT)).toBeInTheDocument()
  })

  it('does not offer editing to customers', async () => {
    signInMock('jean')
    renderApp('/policies/POL-2026-001')
    await screen.findByRole('heading', { level: 1, name: 'Peugeot 208' }, WAIT)
    expect(screen.queryByRole('button', { name: 'Modifier' })).not.toBeInTheDocument()
  })
})

describe('admin edit with optimistic concurrency', () => {
  async function openEditor() {
    signInMock('admin')
    renderApp('/policies/POL-2026-002')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Modifier' }, WAIT))
    const dialog = await screen.findByRole('dialog')
    return { user, dialog }
  }

  it('sends only the changed fields with If-Match and shows the result', async () => {
    const seen: { ifMatch: string | null; body: unknown }[] = []
    server.events.on('request:start', async ({ request }) => {
      if (request.method === 'PUT') seen.push({ ifMatch: request.headers.get('If-Match'), body: await request.clone().json() })
    })
    const { user, dialog } = await openEditor()
    const premium = within(dialog).getByLabelText('Prime annuelle (€)')
    await user.clear(premium)
    await user.type(premium, '455')
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(seen).toHaveLength(1)
    expect(seen[0].ifMatch).toBe('"1"')
    expect(seen[0].body).toMatchObject({ premiumAmount: 455, deductible: 300, coverageLimit: 15000, clientId: 'CLI-002', bonusMalus: 1 })
    const coverage = screen.getByRole('region', { name: 'Garanties' })
    expect(await within(coverage).findByText('455,00 €', spaces, WAIT)).toBeInTheDocument()
    server.events.removeAllListeners()
  })

  it('rejects an invalid amount without calling the server', async () => {
    let calls = 0
    server.use(http.put('*/api/v1/policies/:policyId', () => { calls += 1; return HttpResponse.json({}) }))
    const { user, dialog } = await openEditor()
    const deductible = within(dialog).getByLabelText('Franchise (€)')
    await user.clear(deductible)
    await user.type(deductible, '-10')
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }))
    expect(await within(dialog).findByText('Saisissez un montant positif.')).toBeInTheDocument()
    expect(deductible).toHaveAttribute('aria-invalid', 'true')
    expect(calls).toBe(0)
  })

  it('on 412 explains the conflict, shows the differences and reloads', async () => {
    const latest = { ...SEED_POLICIES[2], premiumAmount: 480, deductible: 250, version: 2 }
    server.use(
      http.put('*/api/v1/policies/:policyId', () => problem(412, 'La police a été modifiée entre-temps.')),
      http.get('*/api/v1/policies/POL-2026-002', () => HttpResponse.json(latest)),
    )
    const { user, dialog } = await openEditor()
    const premium = within(dialog).getByLabelText('Prime annuelle (€)')
    await user.clear(premium)
    await user.type(premium, '455')
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }))
    const conflict = await screen.findByRole('alertdialog', { name: 'Quelqu’un d’autre a modifié ce contrat' })
    await user.click(await within(conflict).findByRole('button', { name: 'Voir les différences' }))
    const row = within(conflict).getByRole('row', { name: /Prime annuelle/ })
    expect(within(row).getAllByRole('cell').map((cell) => cell.textContent)).toEqual(['455', '480'])
    await user.click(within(conflict).getByRole('button', { name: 'Recharger' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(within(screen.getByRole('dialog')).getByLabelText('Prime annuelle (€)')).toHaveValue('480')
  })

  it('shows other save errors inside the form', async () => {
    server.use(http.put('*/api/v1/policies/:policyId', () => problem(422, 'endDate doit être postérieure à startDate.')))
    const { user, dialog } = await openEditor()
    const premium = within(dialog).getByLabelText('Prime annuelle (€)')
    await user.clear(premium)
    await user.type(premium, '455')
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('endDate doit être postérieure à startDate.')
  })
})

describe('quote simulator', () => {
  it('prices the default profile and explains it', async () => {
    signInMock('jean')
    renderApp('/quote')
    expect(await screen.findByText('877,50 €', { selector: '[aria-hidden="true"]', ...spaces }, WAIT)).toBeInTheDocument()
    expect(screen.getByText('soit 73,13 € par mois', spaces)).toBeInTheDocument()
    expect(screen.getAllByText('Valeur du véhicule').length).toBeGreaterThan(1)
  })

  it('debounces slider changes into one request and announces the final price', async () => {
    signInMock('jean')
    const bodies: unknown[] = []
    server.events.on('request:start', async ({ request }) => {
      if (request.url.endsWith('/api/v1/quotes')) bodies.push(await request.clone().json())
    })
    renderApp('/quote')
    await screen.findByText('877,50 €', { selector: '[aria-hidden="true"]', ...spaces }, WAIT)
    const user = userEvent.setup()
    const age = screen.getByRole('slider', { name: 'Âge du conducteur' })
    age.focus()
    await user.keyboard('{Home}{ArrowRight}{ArrowRight}{ArrowRight}{ArrowRight}')
    expect(age).toHaveAttribute('aria-valuetext', '22 ans')
    expect(await screen.findByText('Prime annuelle estimée : 1 404,00 €', spaces, WAIT)).toBeInTheDocument()
    expect(bodies).toHaveLength(2)
    expect(bodies[1]).toMatchObject({ driverAge: 22, coverageType: 'TOUS_RISQUES' })
    server.events.removeAllListeners()
  })

  it('switches coverage', async () => {
    signInMock('jean')
    renderApp('/quote')
    await screen.findByText('877,50 €', { selector: '[aria-hidden="true"]', ...spaces }, WAIT)
    await userEvent.setup().click(screen.getByRole('radio', { name: 'Tiers' }))
    expect(await screen.findByText('Prime annuelle estimée : 463,12 €', spaces, WAIT)).toBeInTheDocument()
  })

  it('shows a skeleton before the first price and an error with retry', async () => {
    signInMock('jean')
    server.use(http.post('*/api/v1/quotes', pending))
    renderApp('/quote')
    await screen.findByRole('heading', { level: 1, name: 'Simuler un tarif' }, WAIT)
    expect(document.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(0)
    server.use(http.post('*/api/v1/quotes', () => problem(422, 'vehicleYear ne peut pas être dans le futur.')))
    await userEvent.setup().click(screen.getByRole('radio', { name: 'Tiers' }))
    expect(await screen.findByText('vehicleYear ne peut pas être dans le futur.', {}, WAIT)).toBeInTheDocument()
  })
})

describe('full replacement on PUT', () => {
  it('sends every contract field, with the edits merged in', () => {
    const policy = withDefaults(SEED_POLICIES[2])
    const payload = replacementFor(policy, { premiumAmount: 455 })
    expect(Object.keys(payload).sort()).toEqual(
      ['bonusMalus', 'clientId', 'clientName', 'coverageLimit', 'coverageType', 'deductible', 'driverBirthDate', 'endDate', 'licensePlate', 'premiumAmount', 'startDate', 'status', 'vehicleModel', 'vehicleValue', 'vehicleYear'],
    )
    expect(payload).toMatchObject({ premiumAmount: 455, deductible: 300, licensePlate: 'JK-789-LM' })
  })

  it('keeps an earlier edit by someone else after a reload (no lost update)', async () => {
    signInMock('admin')
    const user = userEvent.setup()
    const put = (body: object, version: number) =>
      fetch('http://localhost/api/v1/policies/POL-2026-002', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'If-Match': `"${version}"` },
        body: JSON.stringify(body),
      })
    const first = replacementFor(withDefaults(SEED_POLICIES[2]), { deductible: 250 })
    expect((await put(first, 1)).status).toBe(200)
    expect((await put(replacementFor(withDefaults(SEED_POLICIES[2]), { premiumAmount: 455 }), 1)).status).toBe(412)
    renderApp('/policies/POL-2026-002')
    await user.click(await screen.findByRole('button', { name: 'Modifier' }, WAIT))
    const dialog = await screen.findByRole('dialog')
    const premium = within(dialog).getByLabelText('Prime annuelle (€)')
    await user.clear(premium)
    await user.type(premium, '455')
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    const saved = await (await fetch('http://localhost/api/v1/policies/POL-2026-002')).json()
    expect(saved).toMatchObject({ premiumAmount: 455, deductible: 250, version: 3 })
  })
})

describe('premium explanation', () => {
  it('keeps the pricing factors and adds up to the actual premium', () => {
    const quote = computeQuote({ coverageType: 'TOUS_RISQUES', vehicleValue: 18000, vehicleYear: 2021, driverAge: 34, bonusMalus: 1.06 }, 2026)
    const explained = explainPremium(quote, 550)
    expect(explained.premium).toBe(550)
    expect(explained.breakdown.map((factor) => factor.value)).toEqual(quote.breakdown.map((factor) => factor.value))
    const total = explained.base + explained.breakdown.reduce((sum, factor) => sum + factor.impact, 0)
    expect(Math.round(total * 100) / 100).toBe(550)
  })

  it.each([
    [['TIERS', 18000, 2021, 34, 1], 463.12, [95, -11.88, 0, 0]],
    [['TOUS_RISQUES', 18000, 2021, 34, 1], 877.5, [180, -22.5, 0, 0]],
    [['TIERS', 18000, 2021, 22, 1], 741, [95, -11.88, 277.88, 0]],
    [['TOUS_RISQUES', 42000, 2024, 51, 0.72], 1006.99, [612, 66.6, 0, -391.61]],
    [['TIERS', 3500, 2006, 19, 2.4], 1100.78, [-42.75, -50.59, 172, 642.12]],
  ] as const)('matches policy-service pricing for %j', ([coverageType, vehicleValue, vehicleYear, driverAge, bonusMalus], premium, impacts) => {
    const quote = computeQuote({ coverageType, vehicleValue, vehicleYear, driverAge, bonusMalus }, 2026)
    expect(quote.premium).toBe(premium)
    expect(quote.breakdown.map((factor) => factor.impact)).toEqual(impacts)
  })
})
